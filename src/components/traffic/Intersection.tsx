import {
  DIRS,
  ROAD_NAMES,
  lampFor,
  sensorActive,
  type Dir,
  type Lamp,
  type SimState,
} from "@/lib/traffic";

const VISIBLE_CARS = 5;
const CAR_FILLS = ["fill-chart-1", "fill-chart-2", "fill-chart-3", "fill-chart-4", "fill-chart-5"];

// Vehicles keep to the left of the road, as in India.
function carBox(dir: Dir, slot: number) {
  const gap = slot * 24;
  switch (dir) {
    case "north":
      return { x: 212, y: 126 - gap, width: 16, height: 20 };
    case "south":
      return { x: 172, y: 254 + gap, width: 16, height: 20 };
    case "east":
      return { x: 254 + gap, y: 212, width: 20, height: 16 };
    case "west":
      return { x: 126 - gap, y: 172, width: 20, height: 16 };
  }
}

const LIGHTS: Record<Dir, { x: number; y: number; vertical: boolean }> = {
  north: { x: 248, y: 92, vertical: true },
  south: { x: 130, y: 250, vertical: true },
  east: { x: 250, y: 248, vertical: false },
  west: { x: 92, y: 130, vertical: false },
};

const COUNT_LABEL: Record<Dir, { x: number; y: number; anchor: "start" | "end" }> = {
  north: { x: 250, y: 22, anchor: "start" },
  south: { x: 150, y: 386, anchor: "end" },
  east: { x: 392, y: 262, anchor: "end" },
  west: { x: 8, y: 150, anchor: "start" },
};

// IR sensor strips set into each incoming lane, where vehicles enter.
const SENSORS: Record<Dir, { x: number; y: number; width: number; height: number }> = {
  north: { x: 206, y: 8, width: 28, height: 6 },
  south: { x: 166, y: 386, width: 28, height: 6 },
  east: { x: 386, y: 206, width: 6, height: 28 },
  west: { x: 8, y: 166, width: 6, height: 28 },
};

const LAMP_ORDER: Lamp[] = ["red", "yellow", "green"];
const LAMP_ON: Record<Lamp, string> = {
  red: "fill-signal-red",
  yellow: "fill-signal-yellow",
  green: "fill-signal-green",
};
const PHASE_TEXT: Record<Lamp, string> = {
  red: "fill-signal-red",
  yellow: "fill-signal-yellow",
  green: "fill-signal-green",
};

function TrafficLight({ dir, lamp }: { dir: Dir; lamp: Lamp }) {
  const { x, y, vertical } = LIGHTS[dir];
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={vertical ? 22 : 58}
        height={vertical ? 58 : 22}
        rx={7}
        className="fill-lamp-housing stroke-border"
      />
      {LAMP_ORDER.map((color, index) => {
        const offset = 12 + index * 17;
        const on = color === lamp;
        return (
          <circle
            key={color}
            cx={vertical ? x + 11 : x + offset}
            cy={vertical ? y + offset : y + 11}
            r={6.5}
            className={on ? LAMP_ON[color] : "fill-lamp-off"}
            style={on ? { filter: "drop-shadow(0 0 5px currentColor)" } : undefined}
          />
        );
      })}
    </g>
  );
}

export function Intersection({ state }: { state: SimState }) {
  const hold = state.mode === "manual" && state.phase === "green" && !state.emergency;
  return (
    <svg
      viewBox="0 0 400 400"
      role="img"
      aria-label={`Junction: ${ROAD_NAMES[state.active]} is ${state.phase}`}
      className="block h-auto w-full rounded-2xl"
    >
      <rect width="400" height="400" className="fill-verge" />
      <rect x="160" width="80" height="400" className="fill-road" />
      <rect y="160" width="400" height="80" className="fill-road" />

      <g className="stroke-road-line" strokeWidth="2" strokeDasharray="10 10" opacity="0.55">
        <line x1="200" y1="0" x2="200" y2="156" />
        <line x1="200" y1="244" x2="200" y2="400" />
        <line x1="0" y1="200" x2="156" y2="200" />
        <line x1="244" y1="200" x2="400" y2="200" />
      </g>
      <g className="stroke-road-line" strokeWidth="4">
        <line x1="202" y1="156" x2="240" y2="156" />
        <line x1="160" y1="244" x2="198" y2="244" />
        <line x1="244" y1="202" x2="244" y2="240" />
        <line x1="156" y1="160" x2="156" y2="198" />
      </g>

      {DIRS.map((dir) => {
        const queue = state.queues[dir];
        const shown = Math.min(queue, VISIBLE_CARS);
        const label = COUNT_LABEL[dir];
        return (
          <g key={dir}>
            <rect
              {...SENSORS[dir]}
              rx={3}
              data-testid={`sensor-${dir}`}
              data-active={sensorActive(state, dir)}
              className={
                sensorActive(state, dir) ? "fill-sensor" : "fill-lamp-off stroke-sensor/60"
              }
              style={
                sensorActive(state, dir)
                  ? { filter: "drop-shadow(0 0 6px var(--sensor))" }
                  : undefined
              }
            />
            {Array.from({ length: shown }, (_, slot) => (
              <rect
                key={slot}
                {...carBox(dir, slot)}
                rx={4}
                className={CAR_FILLS[slot % CAR_FILLS.length] ?? "fill-chart-1"}
              />
            ))}
            {state.emergency === dir && (
              <rect
                {...carBox(dir, shown)}
                rx={4}
                className="animate-pulse fill-foreground stroke-signal-red"
                strokeWidth={3}
              />
            )}
            <text
              x={label.x}
              y={label.y}
              textAnchor={label.anchor}
              className="fill-foreground font-mono text-[11px] font-bold"
            >
              {queue} waiting
            </text>
            <TrafficLight dir={dir} lamp={lampFor(state, dir)} />
          </g>
        );
      })}

      <text
        x="200"
        y={hold ? 205 : 208}
        textAnchor="middle"
        className={`font-mono font-bold ${hold ? "text-[18px]" : "text-[30px]"} ${PHASE_TEXT[state.phase]}`}
      >
        {hold ? "HOLD" : state.remaining}
      </text>
      <text
        x="200"
        y="226"
        textAnchor="middle"
        className="fill-muted-foreground text-[9px] font-semibold tracking-widest uppercase"
      >
        {state.active}
      </text>
    </svg>
  );
}
