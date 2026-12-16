import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Cable, Check, Copy, Pause, Play, RotateCcw, Siren, Unplug } from "lucide-react";

import { Intersection } from "@/components/traffic/Intersection";
import { Button } from "@/components/ui/button";
import { useBoard } from "@/hooks/use-board";
import { BOARD_SKETCH, PINS, encodeLamps, parseBoardLine } from "@/lib/board";
import {
  DIRS,
  ROAD_NAMES,
  RULES,
  addVehicle,
  averageWait,
  createInitialState,
  lampFor,
  requestGreen,
  sensorActive,
  setMode,
  setRate,
  setSensorsOnly,
  step,
  triggerEmergency,
  type Dir,
  type Lamp,
  type Mode,
  type SimState,
} from "@/lib/traffic";

const DESCRIPTION =
  "Control panel for a four-way traffic light kit: IR sensors under the road count vehicles, and smart green times go to your board over USB.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Smart Traffic Light Controller" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Smart Traffic Light Controller" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Action =
  | { type: "tick" }
  | { type: "rate"; dir: Dir; rate: number }
  | { type: "mode"; mode: Mode }
  | { type: "emergency"; dir: Dir }
  | { type: "request"; dir: Dir }
  | { type: "vehicle"; dir: Dir }
  | { type: "sensors"; on: boolean }
  | { type: "reset" };

function reducer(state: SimState, action: Action): SimState {
  switch (action.type) {
    case "tick":
      return step(state);
    case "rate":
      return setRate(state, action.dir, action.rate);
    case "mode":
      return setMode(state, action.mode);
    case "emergency":
      return triggerEmergency(state, action.dir);
    case "request":
      return requestGreen(state, action.dir);
    case "vehicle":
      return addVehicle(state, action.dir);
    case "sensors":
      return setSensorsOnly(state, action.on);
    case "reset":
      return setSensorsOnly(createInitialState(state.mode), state.sensorsOnly);
  }
}

const MODES: { value: Mode; label: string; hint: string }[] = [
  {
    value: "smart",
    label: "Smart",
    hint: `The busiest road goes next and gets ${RULES.secondsPerVehicle}s of green per waiting vehicle, from ${RULES.minGreen}s to ${RULES.maxGreen}s.`,
  },
  {
    value: "fixed",
    label: "Fixed timer",
    hint: `Every road gets ${RULES.fixedGreen}s of green in turn, busy or empty.`,
  },
  {
    value: "manual",
    label: "Manual",
    hint: "The green stays where it is until you give it to another road.",
  },
];

const SPEEDS = [1, 2, 4] as const;

const LAMP_DOT: Record<Lamp, string> = {
  red: "bg-signal-red",
  yellow: "bg-signal-yellow",
  green: "bg-signal-green",
};

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function Index() {
  const [state, dispatch] = useReducer(reducer, undefined, () => createInitialState());
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [copied, setCopied] = useState(false);

  const onBoardLine = useCallback((line: string) => {
    const message = parseBoardLine(line);
    if (message?.type === "vehicle") dispatch({ type: "vehicle", dir: message.dir });
  }, []);
  const board = useBoard(onBoardLine);
  const connected = board.status === "connected";

  useEffect(() => {
    dispatch({ type: "sensors", on: connected });
  }, [connected]);

  // The junction runs on its own unless the visitor prefers reduced motion.
  useEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setRunning(true);
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => dispatch({ type: "tick" }), 1000 / speed);
    return () => window.clearInterval(timer);
  }, [running, speed]);

  // The board goes all red when it hears nothing, so repeat the lamps every second.
  const command = encodeLamps(state);
  const commandRef = useRef(command);
  commandRef.current = command;
  const { send } = board;
  useEffect(() => {
    if (!connected) return;
    send(command);
  }, [connected, command, send]);
  useEffect(() => {
    if (!connected) return;
    const timer = window.setInterval(() => send(commandRef.current), 1000);
    return () => window.clearInterval(timer);
  }, [connected, send]);

  const activeMode = MODES.find((mode) => mode.value === state.mode);
  const totalCleared = DIRS.reduce((sum, dir) => sum + state.cleared[dir], 0);
  const longestQueue = Math.max(...DIRS.map((dir) => state.queues[dir]));

  const copySketch = async () => {
    await navigator.clipboard.writeText(BOARD_SKETCH);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto grid max-w-6xl grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-4">
          <img src="/favicon.svg" alt="" width={40} height={40} className="size-10 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-lg leading-tight font-bold tracking-tight sm:text-2xl">
              Smart Traffic Light Controller
            </h1>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                className={`size-2 shrink-0 rounded-full ${connected ? "bg-signal-green" : "bg-muted-foreground"}`}
              />
              <span className="truncate">
                {connected ? "Board connected" : "No board connected, showing on screen only"}
              </span>
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid gap-5 lg:sticky lg:top-5">
          <section
            aria-labelledby="board-heading"
            className={`rounded-2xl border border-border bg-card p-4 ${connected ? "shadow-glow" : ""}`}
          >
            <h2 id="board-heading" className="text-base font-semibold">
              Your board
            </h2>
            {board.status === "unsupported" ? (
              <p className="mt-1 text-sm text-muted-foreground">
                This browser cannot talk to a board over USB. Open the app in Chrome or Edge on a
                laptop that the board is plugged into.
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                {connected
                  ? "The lamps on your kit follow the junction below, and the IR sensors under each road count the vehicles."
                  : "Plug the board in with its USB cable, then connect."}
              </p>
            )}
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <p className="min-w-0 truncate font-mono text-sm">
                <span className="text-muted-foreground">Sending </span>
                <span data-testid="board-command" className="font-bold text-primary">
                  {command}
                </span>
              </p>
              {connected ? (
                <Button variant="secondary" onClick={() => void board.disconnect()}>
                  <Unplug /> Disconnect
                </Button>
              ) : (
                <Button
                  onClick={() => void board.connect()}
                  disabled={board.status !== "disconnected"}
                >
                  <Cable /> {board.status === "connecting" ? "Connecting…" : "Connect board"}
                </Button>
              )}
            </div>
            {board.error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {board.error}
              </p>
            )}
          </section>

          <section aria-label="Junction" className="rounded-2xl border border-border bg-card p-2">
            <Intersection state={state} />
          </section>
        </div>

        <div className="grid gap-5">
          <section
            aria-labelledby="control-heading"
            className="rounded-2xl border border-border bg-card p-4"
          >
            <h2 id="control-heading" className="text-base font-semibold">
              Control
            </h2>
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
              {MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={state.mode === mode.value}
                  onClick={() => dispatch({ type: "mode", mode: mode.value })}
                  className="rounded-lg px-2 py-2 text-sm font-semibold text-muted-foreground transition-colors aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  {mode.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{activeMode?.hint}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button onClick={() => setRunning((value) => !value)}>
                {running ? <Pause /> : <Play />} {running ? "Pause" : "Start"}
              </Button>
              <Button variant="secondary" onClick={() => dispatch({ type: "reset" })}>
                <RotateCcw /> Reset
              </Button>
              <div
                role="group"
                aria-label="Speed"
                className="ml-auto flex gap-1 rounded-xl bg-muted p-1"
              >
                {SPEEDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={speed === value}
                    onClick={() => setSpeed(value)}
                    className="rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold text-muted-foreground aria-pressed:bg-secondary aria-pressed:text-foreground"
                  >
                    {value}x
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section aria-label="Roads" className="grid gap-3 sm:grid-cols-2">
            {DIRS.map((dir) => {
              const lamp = lampFor(state, dir);
              const isEmergency = state.emergency === dir;
              const holdsGreen = dir === state.active && state.phase === "green";
              return (
                <article
                  key={dir}
                  aria-label={ROAD_NAMES[dir]}
                  className="rounded-2xl border border-border bg-card p-4"
                >
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                    <span className={`size-3 shrink-0 rounded-full ${LAMP_DOT[lamp]}`} />
                    <h3 className="truncate font-semibold">{ROAD_NAMES[dir]}</h3>
                    <span className="font-mono text-sm text-muted-foreground">
                      <span className="text-lg font-bold text-foreground">{state.queues[dir]}</span>{" "}
                      waiting
                    </span>
                  </div>

                  <p className="mt-3 flex items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>IR sensor</span>
                    <span
                      data-testid={`sensor-status-${dir}`}
                      className={`flex items-center gap-2 font-medium ${sensorActive(state, dir) ? "text-sensor" : ""}`}
                    >
                      <span
                        className={`size-2 rounded-full ${sensorActive(state, dir) ? "bg-sensor" : "bg-lamp-off"}`}
                      />
                      {sensorActive(state, dir) ? "Vehicle detected" : "Clear"}
                    </span>
                  </p>

                  <label className="mt-3 block text-sm text-muted-foreground">
                    <span className="flex justify-between gap-2">
                      <span>{state.sensorsOnly ? "Counted by the sensor" : "Test traffic"}</span>
                      {!state.sensorsOnly && (
                        <span className="font-mono text-foreground">{state.rates[dir]} / min</span>
                      )}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={RULES.maxRate}
                      value={state.rates[dir]}
                      disabled={state.sensorsOnly}
                      onChange={(event) =>
                        dispatch({ type: "rate", dir, rate: Number(event.target.value) })
                      }
                      aria-label={`${ROAD_NAMES[dir]} traffic, vehicles per minute`}
                      className="mt-2 w-full accent-primary disabled:opacity-40"
                    />
                  </label>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {state.mode === "manual" && (
                      <Button
                        size="sm"
                        disabled={holdsGreen || state.requested === dir}
                        onClick={() => dispatch({ type: "request", dir })}
                      >
                        {state.requested === dir ? "Green coming" : "Give green"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={isEmergency ? "destructive" : "secondary"}
                      disabled={state.emergency !== null}
                      onClick={() => dispatch({ type: "emergency", dir })}
                    >
                      <Siren /> {isEmergency ? "Emergency active" : "Emergency"}
                    </Button>
                  </div>
                </article>
              );
            })}
          </section>

          <section aria-label="Numbers" className="grid grid-cols-2 gap-3">
            {[
              { label: "Running time", value: clock(state.time) },
              { label: "Vehicles cleared", value: String(totalCleared) },
              { label: "Average wait", value: `${averageWait(state).toFixed(1)}s` },
              { label: "Longest queue", value: String(longestQueue) },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl border border-border bg-card p-4">
                <p className="text-sm text-muted-foreground">{item.label}</p>
                <p className="font-mono text-2xl font-bold">{item.value}</p>
              </div>
            ))}
          </section>

          <section
            aria-labelledby="log-heading"
            className="rounded-2xl border border-border bg-card p-4"
          >
            <h2 id="log-heading" className="text-base font-semibold">
              Activity
            </h2>
            <ol className="mt-2 grid gap-1.5 text-sm">
              {state.log.map((entry) => (
                <li key={entry.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  <span className="font-mono text-muted-foreground">{clock(entry.time)}</span>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ol>
          </section>

          <section
            aria-labelledby="wiring-heading"
            className="rounded-2xl border border-border bg-card p-4"
          >
            <h2 id="wiring-heading" className="text-base font-semibold">
              Wiring and board code
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Wire each lamp to these pins through a resistor. Set one IR sensor into each road,
              facing up, where vehicles enter: its OUT pin goes to the pin below, VCC to 5V and GND
              to GND. Upload the code once, then connect. Every vehicle that drives over a sensor
              joins that road's queue; until a board is connected, the sliders stand in for them.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Road</th>
                    <th className="py-1 pr-3 font-medium">Red</th>
                    <th className="py-1 pr-3 font-medium">Yellow</th>
                    <th className="py-1 pr-3 font-medium">Green</th>
                    <th className="py-1 font-medium">IR sensor</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {PINS.map((row) => (
                    <tr key={row.road} className="border-t border-border">
                      <td className="py-1.5 pr-3 font-sans">{row.road}</td>
                      <td className="py-1.5 pr-3">{row.red}</td>
                      <td className="py-1.5 pr-3">{row.yellow}</td>
                      <td className="py-1.5 pr-3">{row.green}</td>
                      <td className="py-1.5">{row.sensor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button variant="secondary" className="mt-3" onClick={() => void copySketch()}>
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy board code"}
            </Button>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-primary">
                Show board code
              </summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded-xl bg-muted p-3 font-mono text-xs leading-relaxed">
                {BOARD_SKETCH}
              </pre>
            </details>
          </section>
        </div>
      </main>
    </div>
  );
}
