// Pure simulation of a four-way junction. One call to step() advances one second.

export const DIRS = ["north", "east", "south", "west"] as const;
export type Dir = (typeof DIRS)[number];
export type Mode = "smart" | "fixed" | "manual";
export type Phase = "green" | "yellow";
export type Lamp = "red" | "yellow" | "green";

export const ROAD_NAMES: Record<Dir, string> = {
  north: "North Road",
  east: "East Road",
  south: "South Road",
  west: "West Road",
};

export const RULES = {
  /** Shortest green a road gets in smart mode, in seconds. */
  minGreen: 8,
  /** Longest green a road gets in smart mode, in seconds. */
  maxGreen: 45,
  /** Green seconds granted per waiting vehicle; also the time one vehicle takes to leave. */
  secondsPerVehicle: 2,
  yellow: 3,
  /** Green length for every road in fixed-timer mode. */
  fixedGreen: 20,
  /** Green held for an emergency vehicle. */
  emergencyGreen: 10,
  /** A road that has waited this long goes next, however short its queue. */
  maxWait: 90,
  /** An empty road keeps its green at least this long before it is cut short. */
  emptyCutoff: 3,
  maxRate: 40,
} as const;

export interface LogEntry {
  id: number;
  time: number;
  text: string;
}

export interface SimState {
  time: number;
  mode: Mode;
  active: Dir;
  phase: Phase;
  remaining: number;
  greenTotal: number;
  greenElapsed: number;
  /** Vehicles arriving per minute on each road. */
  rates: Record<Dir, number>;
  queues: Record<Dir, number>;
  /** Fractions of a vehicle still to arrive. */
  carry: Record<Dir, number>;
  /** Seconds each road has had vehicles waiting without a green. */
  waited: Record<Dir, number>;
  cleared: Record<Dir, number>;
  flow: number;
  arrived: number;
  totalWait: number;
  emergency: Dir | null;
  emergencyLeft: number;
  /** Manual mode: the road the operator asked to turn green. */
  requested: Dir | null;
  /** True while a board is connected: vehicles are counted by its IR sensors, not the sliders. */
  sensorsOnly: boolean;
  /** Time each road's IR sensor last saw a vehicle, or -1 if it never did. */
  lastSeen: Record<Dir, number>;
  log: LogEntry[];
  logSeq: number;
}

const LOG_LIMIT = 8;

function addLog(state: SimState, text: string): SimState {
  const entry: LogEntry = { id: state.logSeq, time: state.time, text };
  return { ...state, log: [entry, ...state.log].slice(0, LOG_LIMIT), logSeq: state.logSeq + 1 };
}

export function createInitialState(mode: Mode = "smart"): SimState {
  const queues: Record<Dir, number> = { north: 6, east: 2, south: 4, west: 1 };
  const greenTotal =
    mode === "fixed"
      ? RULES.fixedGreen
      : mode === "manual"
        ? RULES.minGreen
        : greenTimeFor(queues.north);
  return {
    time: 0,
    mode,
    active: "north",
    phase: "green",
    remaining: greenTotal,
    greenTotal,
    greenElapsed: 0,
    rates: { north: 18, east: 8, south: 12, west: 4 },
    queues,
    carry: { north: 0, east: 0.5, south: 0.25, west: 0.75 },
    waited: { north: 0, east: 0, south: 0, west: 0 },
    cleared: { north: 0, east: 0, south: 0, west: 0 },
    flow: 0,
    arrived: 13,
    totalWait: 0,
    emergency: null,
    emergencyLeft: 0,
    requested: null,
    sensorsOnly: false,
    lastSeen: { north: -1, east: -1, south: -1, west: -1 },
    log: [
      {
        id: 0,
        time: 0,
        text: `${ROAD_NAMES.north} green for ${greenTotal}s (${queues.north} waiting)`,
      },
    ],
    logSeq: 1,
  };
}

/** Smart mode: green time grows with the queue, within the minimum and maximum. */
export function greenTimeFor(queue: number): number {
  return Math.min(RULES.maxGreen, Math.max(RULES.minGreen, queue * RULES.secondsPerVehicle));
}

function othersInOrder(active: Dir): Dir[] {
  const start = DIRS.indexOf(active);
  return [1, 2, 3].map((offset) => DIRS[(start + offset) % DIRS.length] ?? active);
}

/** Which road gets the next green. */
export function chooseNext(
  state: Pick<SimState, "mode" | "active" | "queues" | "waited" | "emergency" | "requested">,
): Dir {
  if (state.emergency) return state.emergency;
  const others = othersInOrder(state.active);
  const nextInOrder = others[0] ?? state.active;
  if (state.mode === "manual") return state.requested ?? nextInOrder;
  if (state.mode === "fixed") return nextInOrder;

  const waiting = others.filter((dir) => state.queues[dir] > 0);
  if (waiting.length === 0) return state.queues[state.active] > 0 ? state.active : nextInOrder;

  const starved = waiting.filter((dir) => state.waited[dir] >= RULES.maxWait);
  if (starved.length > 0) {
    return starved.reduce((best, dir) => (state.waited[dir] > state.waited[best] ? dir : best));
  }
  return waiting.reduce((best, dir) => (state.queues[dir] > state.queues[best] ? dir : best));
}

export function lampFor(state: Pick<SimState, "active" | "phase">, dir: Dir): Lamp {
  return dir === state.active ? state.phase : "red";
}

export function averageWait(state: Pick<SimState, "totalWait" | "arrived">): number {
  return state.arrived === 0 ? 0 : state.totalWait / state.arrived;
}

/** Advance the junction by one second. */
export function step(prev: SimState): SimState {
  let state: SimState = {
    ...prev,
    time: prev.time + 1,
    queues: { ...prev.queues },
    carry: { ...prev.carry },
    waited: { ...prev.waited },
    cleared: { ...prev.cleared },
    lastSeen: { ...prev.lastSeen },
  };

  // Without a board the sliders stand in for vehicles driving over the sensors.
  for (const dir of DIRS) {
    if (state.sensorsOnly) break;
    state.carry[dir] += state.rates[dir] / 60;
    while (state.carry[dir] >= 1) {
      state.carry[dir] -= 1;
      state.queues[dir] += 1;
      state.arrived += 1;
      state.lastSeen[dir] = state.time;
    }
  }

  const active = state.active;

  if (state.phase === "green") {
    state.flow += 1 / RULES.secondsPerVehicle;
    while (state.flow >= 1 && state.queues[active] > 0) {
      state.flow -= 1;
      state.queues[active] -= 1;
      state.cleared[active] += 1;
    }
    if (state.queues[active] === 0) state.flow = 0;

    state.remaining -= 1;
    state.greenElapsed += 1;

    const othersWaiting = DIRS.some((dir) => dir !== active && state.queues[dir] > 0);
    if (state.emergency === active) {
      state.emergencyLeft -= 1;
      if (state.emergencyLeft <= 0) {
        state.emergency = null;
        state.emergencyLeft = 0;
        state = addLog(state, `Emergency vehicle cleared ${ROAD_NAMES[active]}`);
      } else {
        state.remaining = Math.max(state.remaining, 1);
      }
    } else if (state.emergency) {
      state.remaining = 0;
    } else if (state.mode === "manual") {
      // Manual mode holds the green until the operator asks for another road.
      if (state.requested === active) state.requested = null;
      state.remaining = state.requested ? 0 : Math.max(state.remaining, 1);
    } else if (
      state.mode === "smart" &&
      state.remaining > 0 &&
      state.queues[active] === 0 &&
      state.greenElapsed >= RULES.emptyCutoff &&
      othersWaiting
    ) {
      state.remaining = 0;
      state = addLog(state, `${ROAD_NAMES[active]} is empty, green cut short`);
    }

    if (state.remaining <= 0) {
      state.phase = "yellow";
      state.remaining = RULES.yellow;
    }
  } else {
    state.remaining -= 1;
    if (state.remaining <= 0) {
      const next = chooseNext(state);
      const isEmergency = state.emergency === next;
      const greenTotal = isEmergency
        ? RULES.emergencyGreen
        : state.mode === "fixed"
          ? RULES.fixedGreen
          : state.mode === "manual"
            ? RULES.minGreen
            : greenTimeFor(state.queues[next]);
      state.active = next;
      state.phase = "green";
      state.greenTotal = greenTotal;
      state.remaining = greenTotal;
      state.greenElapsed = 0;
      state.flow = 0;
      if (isEmergency) state.emergencyLeft = RULES.emergencyGreen;
      if (state.requested === next) state.requested = null;
      state = addLog(
        state,
        isEmergency
          ? `${ROAD_NAMES[next]} green for emergency vehicle`
          : state.mode === "manual"
            ? `${ROAD_NAMES[next]} green, held by operator`
            : `${ROAD_NAMES[next]} green for ${greenTotal}s (${state.queues[next]} waiting)`,
      );
    }
  }

  for (const dir of DIRS) {
    const hasGreen = dir === state.active && state.phase === "green";
    state.waited[dir] = hasGreen || state.queues[dir] === 0 ? 0 : state.waited[dir] + 1;
    state.totalWait += hasGreen ? 0 : state.queues[dir];
  }

  return state;
}

export function setRate(state: SimState, dir: Dir, rate: number): SimState {
  const clamped = Math.min(RULES.maxRate, Math.max(0, Math.round(rate)));
  return { ...state, rates: { ...state.rates, [dir]: clamped } };
}

export function setMode(state: SimState, mode: Mode): SimState {
  if (state.mode === mode) return state;
  const text =
    mode === "smart"
      ? "Switched to smart control"
      : mode === "fixed"
        ? "Switched to fixed timer"
        : "Switched to manual control";
  return addLog({ ...state, mode, requested: null }, text);
}

/** An emergency vehicle on a road gets the next green, ahead of every queue. */
export function triggerEmergency(state: SimState, dir: Dir): SimState {
  if (state.emergency) return state;
  const next = addLog(
    { ...state, emergency: dir },
    `Emergency vehicle approaching on ${ROAD_NAMES[dir]}`,
  );
  if (dir === state.active && state.phase === "green") {
    next.emergencyLeft = RULES.emergencyGreen;
    next.remaining = Math.max(state.remaining, RULES.emergencyGreen);
    next.greenTotal = Math.max(state.greenTotal, next.remaining);
  }
  return next;
}

/** Manual mode: ask for a road to turn green; the current green ends through yellow first. */
export function requestGreen(state: SimState, dir: Dir): SimState {
  if (state.mode !== "manual" || state.requested === dir) return state;
  if (dir === state.active && state.phase === "green") return state;
  return addLog({ ...state, requested: dir }, `Operator asked for ${ROAD_NAMES[dir]}`);
}

/** The IR sensor under a road saw one more vehicle join its queue. */
export function addVehicle(state: SimState, dir: Dir): SimState {
  return {
    ...state,
    queues: { ...state.queues, [dir]: state.queues[dir] + 1 },
    arrived: state.arrived + 1,
    lastSeen: { ...state.lastSeen, [dir]: state.time },
  };
}

/** With a board connected, only its IR sensors add vehicles; the sliders are ignored. */
export function setSensorsOnly(state: SimState, sensorsOnly: boolean): SimState {
  if (state.sensorsOnly === sensorsOnly) return state;
  return addLog(
    { ...state, sensorsOnly },
    sensorsOnly ? "IR sensors are now counting vehicles" : "Board disconnected, sliders set the traffic",
  );
}

/** Whether a road's IR sensor is showing a vehicle right now. */
export function sensorActive(state: Pick<SimState, "time" | "lastSeen">, dir: Dir): boolean {
  return state.lastSeen[dir] >= 0 && state.time - state.lastSeen[dir] <= 1;
}
