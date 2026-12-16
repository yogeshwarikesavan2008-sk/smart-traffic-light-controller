import { describe, expect, it } from "vitest";
import { encodeLamps, parseBoardLine } from "@/lib/board";
import {
  RULES,
  chooseNext,
  createInitialState,
  greenTimeFor,
  lampFor,
  addVehicle,
  requestGreen,
  sensorActive,
  setSensorsOnly,
  setMode,
  step,
  triggerEmergency,
  DIRS,
  type SimState,
} from "@/lib/traffic";

function run(state: SimState, seconds: number): SimState {
  let current = state;
  for (let i = 0; i < seconds; i += 1) current = step(current);
  return current;
}

describe("smart traffic light rules", () => {
  it("gives 2 seconds of green per waiting vehicle, between 8 and 45 seconds", () => {
    expect(greenTimeFor(0)).toBe(8);
    expect(greenTimeFor(10)).toBe(20);
    expect(greenTimeFor(100)).toBe(45);
  });

  it("sends the busiest road next in smart mode", () => {
    const base = createInitialState("smart");
    const state = { ...base, queues: { north: 0, east: 2, south: 9, west: 4 } };
    expect(chooseNext(state)).toBe("south");
  });

  it("goes round in order in fixed mode, whatever the queues", () => {
    const base = createInitialState("fixed");
    const state = { ...base, queues: { north: 0, east: 0, south: 9, west: 4 } };
    expect(chooseNext(state)).toBe("east");
  });

  it("serves a road that waited 90 seconds before a busier one", () => {
    const base = createInitialState("smart");
    const state = {
      ...base,
      queues: { north: 0, east: 1, south: 12, west: 0 },
      waited: { north: 0, east: RULES.maxWait, south: 10, west: 0 },
    };
    expect(chooseNext(state)).toBe("east");
  });

  it("turns the emergency road green right after the yellow", () => {
    const state = triggerEmergency(createInitialState("smart"), "west");
    const after = run(state, 1 + RULES.yellow);
    expect(after.active).toBe("west");
    expect(after.phase).toBe("green");
    expect(run(after, RULES.emergencyGreen).emergency).toBeNull();
  });

  it("never shows green on two roads at once", () => {
    let state = createInitialState("smart");
    for (let i = 0; i < 300; i += 1) {
      state = step(state);
      const greens = DIRS.filter((dir) => lampFor(state, dir) !== "red");
      expect(greens.length).toBe(1);
    }
  });

  it("holds the green in manual mode until another road is asked for", () => {
    const manual = setMode(createInitialState("smart"), "manual");
    const held = run(manual, 120);
    expect(held.active).toBe("north");
    expect(held.phase).toBe("green");

    const after = run(requestGreen(held, "south"), 1 + RULES.yellow);
    expect(after.active).toBe("south");
    expect(after.phase).toBe("green");
  });
});

describe("IR sensors under the road", () => {
  it("counts only sensor vehicles while a board is connected", () => {
    const start = setSensorsOnly(createInitialState("manual"), true);
    const arrivedBefore = start.arrived;
    const after = run(start, 60);
    expect(after.arrived).toBe(arrivedBefore);

    const seen = addVehicle(after, "east");
    expect(seen.queues.east).toBe(after.queues.east + 1);
    expect(sensorActive(seen, "east")).toBe(true);
    expect(sensorActive(seen, "west")).toBe(false);
    expect(sensorActive(run(seen, 3), "east")).toBe(false);
  });
});

describe("board messages", () => {
  it("sends one lamp letter per road in north, east, south, west order", () => {
    const state = createInitialState("smart");
    expect(encodeLamps(state)).toBe("L:GRRR");
    expect(encodeLamps({ active: "south", phase: "yellow" })).toBe("L:RRYR");
  });

  it("reads a vehicle seen by a sensor and ignores anything else", () => {
    expect(parseBoardLine("V:W\r")).toEqual({ type: "vehicle", dir: "west" });
    expect(parseBoardLine("READY")).toEqual({ type: "ready" });
    expect(parseBoardLine("V:X")).toBeNull();
    expect(parseBoardLine("hello")).toBeNull();
  });
});
