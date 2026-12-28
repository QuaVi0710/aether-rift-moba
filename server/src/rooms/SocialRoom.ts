import { Room, matchMaker, type Client } from 'colyseus';
import { schema, type SchemaType } from '@colyseus/schema';
import { prisma } from '../config/gameConfig.ts';

const OnlineUserSchema = schema({
  userId: { type: 'string', default: '' },
  username: { type: 'string', default: '' },
  displayName: { type: 'string', default: '' },
  status: { type: 'string', default: 'ONLINE' }, // ONLINE | IN_QUEUE | IN_LOBBY | IN_MATCH
});
type OnlineUserSchema = SchemaType<typeof OnlineUserSchema>;

const SocialState = schema({
  onlineUsers: { map: OnlineUserSchema },
  queueSize: { type: 'number', default: 0 },
});
type SocialState = SchemaType<typeof SocialState>;

interface QueueOffer {
  id: string;
  sessionIds: string[];
  accepted: Set<string>;
  timer: NodeJS.Timeout;
  fillWithBots: boolean;
}

/**
 * Single global SocialRoom handling:
 * - Realtime player presence (ONLINE / IN_QUEUE / IN_LOBBY / IN_MATCH)
 * - Global Hub chat
 * - Realtime Custom Lobby invitations pushed directly to online friends
 * - 5v5 Normal Matchmaking Queue with Match Found Accept/Decline popup
 */
export class SocialRoom extends Room<SocialState> {
  private readonly sessionToUser = new Map<string, { userId: string; username: string; displayName: string }>();
  private readonly queue: string[] = [];
  private activeOffer: QueueOffer | null = null;

  onCreate() {
    this.setState(new SocialState());

    this.onMessage('set_status', (client, data: { status: string }) => {
      const u = this.sessionToUser.get(client.sessionId);
      if (!u) return;
      const entry = this.state.onlineUsers.get(u.userId);
      if (entry && ['ONLINE', 'IN_QUEUE', 'IN_LOBBY', 'IN_MATCH'].includes(data?.status)) {
        entry.status = data.status;
        void prisma.user.update({ where: { id: u.userId }, data: { status: data.status } }).catch(() => {});
      }
    });

    this.onMessage('hub_chat', (client, data: { text: string }) => {
      const u = this.sessionToUser.get(client.sessionId);
      const text = String(data?.text ?? '').trim().slice(0, 200);
      if (!u || !text) return;
      this.broadcast('hub_chat', {
        from: u.displayName,
        text,
        at: Date.now(),
      });
    });

    this.onMessage('invite_to_lobby', (client, data: { targetUserId: string; lobbyId: string; lobbyName: string; password?: string }) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (!sender || !data?.targetUserId || !data?.lobbyId) return;
      for (const other of this.clients) {
        const info = this.sessionToUser.get(other.sessionId);
        if (info?.userId === data.targetUserId) {
          other.send('lobby_invite', {
            fromName: sender.displayName,
            lobbyId: data.lobbyId,
            lobbyName: data.lobbyName,
            password: data.password ?? '',
          });
        }
      }
    });

    this.onMessage('queue_join', (client, data?: { quickFillBots?: boolean }) => {
      if (!this.queue.includes(client.sessionId)) {
        this.queue.push(client.sessionId);
      }
      this.state.queueSize = this.queue.length;
      const u = this.sessionToUser.get(client.sessionId);
      if (u) {
        const entry = this.state.onlineUsers.get(u.userId);
        if (entry) entry.status = 'IN_QUEUE';
      }

      // Trigger Match Found immediately when 10 players queued OR when quickFillBots is enabled (for solo/small-group 5v5 play!)
      if (!this.activeOffer && (this.queue.length >= 10 || data?.quickFillBots)) {
        this.createMatchOffer(Boolean(data?.quickFillBots));
      }
    });

    this.onMessage('queue_leave', (client) => {
      this.removeFromQueue(client.sessionId);
    });

    this.onMessage('queue_respond', async (client, data: { offerId: string; accept: boolean }) => {
      if (!this.activeOffer || this.activeOffer.id !== data?.offerId) return;
      if (!this.activeOffer.sessionIds.includes(client.sessionId)) return;

      if (!data.accept) {
        this.cancelOffer('Một người chơi đã từ chối trận đấu.');
        return;
      }

      this.activeOffer.accepted.add(client.sessionId);
      this.broadcastOfferProgress();

      if (this.activeOffer.accepted.size >= this.activeOffer.sessionIds.length) {
        const offer = this.activeOffer;
        clearTimeout(offer.timer);
        this.activeOffer = null;

        // Create a dedicated LobbyRoom starting directly in CHAMP_SELECT with auto-filled Bot AI for remaining 5v5 slots!
        const roomListing = await matchMaker.createRoom('lobby', {
          name: 'Đấu Thường 5v5',
          mode: 'NORMAL_5V5',
          autoStartChampSelect: true,
          fillEmptyWithBots: offer.fillWithBots || offer.sessionIds.length < 10,
        });

        for (const sid of offer.sessionIds) {
          this.removeFromQueue(sid);
          const target = this.clients.find((c) => c.sessionId === sid);
          target?.send('match_ready', { lobbyId: roomListing.roomId });
        }
      }
    });
  }

  private createMatchOffer(fillWithBots: boolean) {
    const participants = this.queue.splice(0, 10);
    this.state.queueSize = this.queue.length;
    const offerId = `offer_${Date.now()}`;
    const timer = setTimeout(() => {
      this.cancelOffer('Hết thời gian chấp nhận trận đấu.');
    }, 15000);

    this.activeOffer = {
      id: offerId,
      sessionIds: participants,
      accepted: new Set(),
      timer,
      fillWithBots,
    };

    for (const sid of participants) {
      const target = this.clients.find((c) => c.sessionId === sid);
      target?.send('match_found', {
        offerId,
        totalPlayers: participants.length,
        acceptedCount: 0,
        timeoutSec: 15,
      });
    }
  }

  private broadcastOfferProgress() {
    if (!this.activeOffer) return;
    for (const sid of this.activeOffer.sessionIds) {
      const target = this.clients.find((c) => c.sessionId === sid);
      target?.send('match_found_update', {
        offerId: this.activeOffer.id,
        totalPlayers: this.activeOffer.sessionIds.length,
        acceptedCount: this.activeOffer.accepted.size,
      });
    }
  }

  private cancelOffer(reason: string) {
    if (!this.activeOffer) return;
    clearTimeout(this.activeOffer.timer);
    const sids = this.activeOffer.sessionIds;
    this.activeOffer = null;
    for (const sid of sids) {
      const target = this.clients.find((c) => c.sessionId === sid);
      target?.send('match_cancelled', { reason });
      const u = this.sessionToUser.get(sid);
      if (u) {
        const entry = this.state.onlineUsers.get(u.userId);
        if (entry) entry.status = 'ONLINE';
      }
    }
  }

  private removeFromQueue(sessionId: string) {
    const idx = this.queue.indexOf(sessionId);
    if (idx !== -1) this.queue.splice(idx, 1);
    this.state.queueSize = this.queue.length;
    const u = this.sessionToUser.get(sessionId);
    if (u) {
      const entry = this.state.onlineUsers.get(u.userId);
      if (entry && entry.status === 'IN_QUEUE') entry.status = 'ONLINE';
    }
  }

  onJoin(client: Client, options?: { userId?: string; username?: string; displayName?: string }) {
    const userId = options?.userId ?? `guest_${client.sessionId}`;
    const username = options?.username ?? `guest_${client.sessionId.slice(0, 4)}`;
    const displayName = options?.displayName ?? username;
    this.sessionToUser.set(client.sessionId, { userId, username, displayName });

    const entry = new OnlineUserSchema({ userId, username, displayName, status: 'ONLINE' });
    this.state.onlineUsers.set(userId, entry);
  }

  onLeave(client: Client) {
    this.removeFromQueue(client.sessionId);
    const u = this.sessionToUser.get(client.sessionId);
    this.sessionToUser.delete(client.sessionId);
    if (u) {
      this.state.onlineUsers.delete(u.userId);
      if (!u.userId.startsWith('guest_')) {
        void prisma.user.update({ where: { id: u.userId }, data: { status: 'OFFLINE' } }).catch(() => {});
      }
    }
  }
}
