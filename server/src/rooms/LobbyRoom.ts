import { Room, matchMaker, type Client } from 'colyseus';
import { schema, type SchemaType } from '@colyseus/schema';
import {
  BOT_DIFFICULTIES,
  LANES,
  SUMMONER_SPELLS,
  type BotDifficulty,
  type LaneId,
  type SummonerSpellId,
  type TeamId,
} from '@moba/shared';
import { gameConfigService } from '../config/gameConfig.ts';

export const LobbySlotSchema = schema({
  slotIndex: { type: 'number', default: 0 }, // 0..4 BLUE, 5..9 RED
  team: { type: 'string', default: 'BLUE' },
  occupied: { type: 'boolean', default: false },
  isBot: { type: 'boolean', default: false },
  sessionId: { type: 'string', default: '' },
  userId: { type: 'string', default: '' },
  displayName: { type: 'string', default: '' },
  championSlug: { type: 'string', default: 'kaelen' },
  botDifficulty: { type: 'string', default: 'MEDIUM' },
  assignedLane: { type: 'string', default: 'MID' },
  spell1: { type: 'string', default: 'FLASH' },
  spell2: { type: 'string', default: 'IGNITE' },
  locked: { type: 'boolean', default: false },
});
export type LobbySlotSchema = SchemaType<typeof LobbySlotSchema>;

export const LobbyState = schema({
  name: { type: 'string', default: 'Custom 5v5' },
  mode: { type: 'string', default: 'CUSTOM' }, // CUSTOM | NORMAL_5V5
  hasPassword: { type: 'boolean', default: false },
  hostSessionId: { type: 'string', default: '' },
  phase: { type: 'string', default: 'WAITING' }, // WAITING | CHAMP_SELECT | LOADING | STARTED
  countdownSec: { type: 'number', default: 0 },
  matchRoomId: { type: 'string', default: '' },
  slots: { array: LobbySlotSchema },
});
export type LobbyState = SchemaType<typeof LobbyState>;

export interface RosterEntry {
  slotIndex: number;
  team: TeamId;
  isBot: boolean;
  userId?: string;
  displayName: string;
  championSlug: string;
  botDifficulty: BotDifficulty;
  assignedLane: LaneId;
  spell1: SummonerSpellId;
  spell2: SummonerSpellId;
}

const DEFAULT_LANES: LaneId[] = ['TOP', 'JUNGLE', 'MID', 'BOT', 'SUPPORT'];

export class LobbyRoom extends Room<LobbyState> {
  private password = '';
  private fillEmptyWithBots = false;
  private autoStartChampSelect = false;
  private phaseTimer: NodeJS.Timeout | null = null;
  private emptyDisposeTimer: NodeJS.Timeout | null = null;

  onCreate(options?: {
    name?: string;
    password?: string;
    mode?: 'CUSTOM' | 'NORMAL_5V5';
    autoStartChampSelect?: boolean;
    fillEmptyWithBots?: boolean;
  }) {
    this.autoDispose = false;
    this.maxClients = 10;
    this.password = String(options?.password ?? '').trim();
    this.autoStartChampSelect = Boolean(options?.autoStartChampSelect);
    this.fillEmptyWithBots = Boolean(options?.fillEmptyWithBots);

    const state = new LobbyState({
      name: String(options?.name ?? 'Phòng Tùy Chỉnh 5v5').slice(0, 36),
      mode: options?.mode ?? 'CUSTOM',
      hasPassword: this.password.length > 0,
      phase: 'WAITING',
    });

    for (let i = 0; i < 10; i++) {
      state.slots.push(
        new LobbySlotSchema({
          slotIndex: i,
          team: i < 5 ? 'BLUE' : 'RED',
          occupied: false,
          assignedLane: DEFAULT_LANES[i % 5],
        }),
      );
    }

    this.setState(state);
    this.setMetadata({
      name: state.name,
      mode: state.mode,
      hasPassword: state.hasPassword,
      phase: state.phase,
    });
    this.registerMessages();
  }

  onAuth(_client: Client, options?: { password?: string }) {
    if (this.password && options?.password !== this.password) {
      throw new Error('Mật khẩu phòng không đúng!');
    }
    if (this.state.phase !== 'WAITING' && !this.autoStartChampSelect) {
      throw new Error('Phòng đã bắt đầu trận đấu.');
    }
    return true;
  }

  onJoin(client: Client, options?: { userId?: string; displayName?: string }) {
    if (this.emptyDisposeTimer) {
      clearTimeout(this.emptyDisposeTimer);
      this.emptyDisposeTimer = null;
    }
    if (!this.state.hostSessionId) {
      this.state.hostSessionId = client.sessionId;
    }

    const freeSlot = this.state.slots.find((s) => !s.occupied);
    if (freeSlot) {
      const champs = gameConfigService.getSnapshot().champions;
      freeSlot.occupied = true;
      freeSlot.isBot = false;
      freeSlot.sessionId = client.sessionId;
      freeSlot.userId = options?.userId ?? '';
      freeSlot.displayName = (options?.displayName ?? `Player_${client.sessionId.slice(0, 4)}`).slice(0, 24);
      freeSlot.championSlug = champs[0]?.slug ?? 'kaelen';
      freeSlot.locked = false;
    }

    if (this.autoStartChampSelect && this.state.phase === 'WAITING') {
      if (this.fillEmptyWithBots) this.fillRemainingWithBots();
      this.enterChampSelect();
    }
  }

  onLeave(client: Client) {
    const slot = this.state.slots.find((s) => s.sessionId === client.sessionId);
    if (slot && this.state.phase === 'WAITING') {
      slot.occupied = false;
      slot.sessionId = '';
      slot.userId = '';
      slot.displayName = '';
      slot.locked = false;
    }
    if (this.state.hostSessionId === client.sessionId) {
      const nextHuman = this.state.slots.find((s) => s.occupied && !s.isBot);
      this.state.hostSessionId = nextHuman?.sessionId ?? '';
    }
    if (this.clients.length === 0) {
      if (this.emptyDisposeTimer) clearTimeout(this.emptyDisposeTimer);
      this.emptyDisposeTimer = setTimeout(() => {
        if (this.clients.length === 0) void this.disconnect();
      }, 8000);
    }
  }

  onDispose() {
    if (this.phaseTimer) clearInterval(this.phaseTimer);
    if (this.emptyDisposeTimer) clearTimeout(this.emptyDisposeTimer);
  }

  private fillRemainingWithBots() {
    const champs = gameConfigService.getSnapshot().champions;
    for (const slot of this.state.slots) {
      if (slot.occupied) continue;
      const pick = champs[slot.slotIndex % Math.max(1, champs.length)];
      slot.occupied = true;
      slot.isBot = true;
      slot.sessionId = '';
      slot.userId = '';
      const laneNames: Record<string, string> = { TOP: 'Đường Trên', JUNGLE: 'Đi Rừng', MID: 'Đường Giữa', BOT: 'Đường Dưới', SUPPORT: 'Hỗ Trợ' };
      slot.displayName = `Bot ${pick?.name ?? 'AI'} (${laneNames[slot.assignedLane] ?? slot.assignedLane})`;
      slot.championSlug = pick?.slug ?? 'kaelen';
      slot.botDifficulty = 'MEDIUM';
      slot.locked = true;
    }
  }

  private registerMessages() {
    this.onMessage('switch_slot', (client, data: { targetSlot: number }) => {
      if (this.state.phase !== 'WAITING') return;
      const target = this.state.slots[Number(data?.targetSlot)];
      const current = this.state.slots.find((s) => s.sessionId === client.sessionId);
      if (!target || !current || target.occupied) return;

      target.occupied = true;
      target.isBot = false;
      target.sessionId = current.sessionId;
      target.userId = current.userId;
      target.displayName = current.displayName;
      target.championSlug = current.championSlug;
      target.spell1 = current.spell1;
      target.spell2 = current.spell2;

      current.occupied = false;
      current.sessionId = '';
      current.userId = '';
      current.displayName = '';
    });

    this.onMessage(
      'add_bot',
      (
        client,
        data: { slotIndex: number; championSlug?: string; difficulty?: BotDifficulty; lane?: LaneId },
      ) => {
        if (this.state.phase !== 'WAITING' || client.sessionId !== this.state.hostSessionId) return;
        const slot = this.state.slots[Number(data?.slotIndex)];
        if (!slot || (slot.occupied && !slot.isBot)) return;
        const champs = gameConfigService.getSnapshot().champions;
        const champ = champs.find((c) => c.slug === data?.championSlug) ?? champs[slot.slotIndex % Math.max(1, champs.length)];
        const diff = BOT_DIFFICULTIES.includes(data?.difficulty as BotDifficulty) ? data!.difficulty! : 'MEDIUM';
        const lane = LANES.includes(data?.lane as LaneId) ? data!.lane! : DEFAULT_LANES[slot.slotIndex % 5];

        slot.occupied = true;
        slot.isBot = true;
        slot.sessionId = '';
        slot.userId = '';
        slot.championSlug = champ?.slug ?? 'kaelen';
        slot.botDifficulty = diff;
        slot.assignedLane = lane;
        slot.displayName = `Bot ${champ?.name ?? 'AI'} [${diff}]`;
        slot.locked = true;
      },
    );

    this.onMessage('remove_bot', (client, data: { slotIndex: number }) => {
      if (this.state.phase !== 'WAITING' || client.sessionId !== this.state.hostSessionId) return;
      const slot = this.state.slots[Number(data?.slotIndex)];
      if (!slot || !slot.isBot) return;
      slot.occupied = false;
      slot.isBot = false;
      slot.displayName = '';
      slot.locked = false;
    });

    this.onMessage('fill_bots', (client) => {
      if (this.state.phase !== 'WAITING' || client.sessionId !== this.state.hostSessionId) return;
      this.fillRemainingWithBots();
    });

    this.onMessage('lobby_chat', (client, data: { text: string }) => {
      const slot = this.state.slots.find((s) => s.sessionId === client.sessionId);
      const text = String(data?.text ?? '').trim().slice(0, 200);
      if (!slot || !text) return;
      this.broadcast('lobby_chat', { from: slot.displayName, team: slot.team, text, at: Date.now() });
    });

    this.onMessage('start_champ_select', (client) => {
      if (this.state.phase !== 'WAITING' || client.sessionId !== this.state.hostSessionId) return;
      this.enterChampSelect();
    });

    this.onMessage('select_champion', (client, data: { slug: string }) => {
      if (this.state.phase !== 'CHAMP_SELECT') return;
      const slot = this.state.slots.find((s) => s.sessionId === client.sessionId);
      const valid = gameConfigService.getSnapshot().champions.some((c) => c.slug === data?.slug);
      if (!slot || slot.locked || !valid) return;
      slot.championSlug = data.slug;
    });

    this.onMessage('select_spells', (client, data: { spell1: SummonerSpellId; spell2: SummonerSpellId }) => {
      if (this.state.phase !== 'CHAMP_SELECT') return;
      const slot = this.state.slots.find((s) => s.sessionId === client.sessionId);
      if (!slot) return;
      if (SUMMONER_SPELLS.includes(data?.spell1)) slot.spell1 = data.spell1;
      if (SUMMONER_SPELLS.includes(data?.spell2) && data.spell2 !== slot.spell1) slot.spell2 = data.spell2;
    });

    this.onMessage('lock_in', (client) => {
      if (this.state.phase !== 'CHAMP_SELECT') return;
      const slot = this.state.slots.find((s) => s.sessionId === client.sessionId);
      if (!slot) return;
      slot.locked = true;
      const allHumansLocked = this.state.slots.every((s) => !s.occupied || s.isBot || s.locked);
      if (allHumansLocked) {
        void this.launchLoadingAndMatch();
      }
    });
  }

  private enterChampSelect() {
    this.state.phase = 'CHAMP_SELECT';
    this.state.countdownSec = 30;
    this.setMetadata({ name: this.state.name, mode: this.state.mode, hasPassword: this.state.hasPassword, phase: 'CHAMP_SELECT' });

    if (this.phaseTimer) clearInterval(this.phaseTimer);
    this.phaseTimer = setInterval(() => {
      this.state.countdownSec = Math.max(0, this.state.countdownSec - 1);
      if (this.state.countdownSec <= 0) {
        for (const s of this.state.slots) {
          if (s.occupied) s.locked = true;
        }
        void this.launchLoadingAndMatch();
      }
    }, 1000);
  }

  private async launchLoadingAndMatch() {
    if (this.state.phase === 'LOADING' || this.state.phase === 'STARTED') return;
    if (this.phaseTimer) {
      clearInterval(this.phaseTimer);
      this.phaseTimer = null;
    }

    this.state.phase = 'LOADING';
    this.state.countdownSec = 3;

    const roster: RosterEntry[] = this.state.slots
      .filter((s) => s.occupied)
      .map((s) => ({
        slotIndex: s.slotIndex,
        team: s.team as TeamId,
        isBot: s.isBot,
        userId: s.userId || undefined,
        displayName: s.displayName,
        championSlug: s.championSlug,
        botDifficulty: s.botDifficulty as BotDifficulty,
        assignedLane: s.assignedLane as LaneId,
        spell1: s.spell1 as SummonerSpellId,
        spell2: s.spell2 as SummonerSpellId,
      }));

    const matchListing = await matchMaker.createRoom('match', {
      mode: this.state.mode,
      roster,
    });
    this.state.matchRoomId = matchListing.roomId;

    setTimeout(() => {
      this.state.phase = 'STARTED';
      this.broadcast('enter_match', { matchRoomId: matchListing.roomId, roster });
    }, 2500);
  }
}
