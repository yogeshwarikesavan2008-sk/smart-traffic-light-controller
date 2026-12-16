// The messages the app and the traffic light board exchange over the USB cable.
// App -> board, once a second: "L:" + one letter per road (north, east, south, west),
// R, Y or G, for example "L:GRRR". Board -> app: "V:N" each time a sensor sees a new
// vehicle on a road, and "READY" after it starts.
import { DIRS, lampFor, type Dir, type SimState } from "./traffic";

export const BAUD_RATE = 9600;

const LAMP_LETTER = { red: "R", yellow: "Y", green: "G" } as const;
const ROAD_BY_LETTER: Record<string, Dir> = { N: "north", E: "east", S: "south", W: "west" };

export function encodeLamps(state: Pick<SimState, "active" | "phase">): string {
  return `L:${DIRS.map((dir) => LAMP_LETTER[lampFor(state, dir)]).join("")}`;
}

export type BoardMessage = { type: "vehicle"; dir: Dir } | { type: "ready" };

export function parseBoardLine(line: string): BoardMessage | null {
  const text = line.trim().toUpperCase();
  if (text === "READY") return { type: "ready" };
  const match = /^V:([NESW])$/.exec(text);
  const dir = match?.[1] ? ROAD_BY_LETTER[match[1]] : undefined;
  return dir ? { type: "vehicle", dir } : null;
}

export const PINS: { road: string; red: number; yellow: number; green: number; sensor: string }[] =
  [
    { road: "North Road", red: 2, yellow: 3, green: 4, sensor: "A0" },
    { road: "East Road", red: 5, yellow: 6, green: 7, sensor: "A1" },
    { road: "South Road", red: 8, yellow: 9, green: 10, sensor: "A2" },
    { road: "West Road", red: 11, yellow: 12, green: 13, sensor: "A3" },
  ];

export const BOARD_SKETCH = `// Smart Traffic Light Controller - board code (Arduino)
// Upload this, then press "Connect board" in the app.

// {red, yellow, green} pins for North, East, South, West
const int LAMPS[4][3] = {{2, 3, 4}, {5, 6, 7}, {8, 9, 10}, {11, 12, 13}};

// IR sensors set into the road surface, facing up, one per road.
// The module output goes LOW while a vehicle is over it.
const bool USE_SENSORS = true;
const int SENSORS[4] = {A0, A1, A2, A3};
const char ROADS[4] = {'N', 'E', 'S', 'W'};

bool seen[4] = {false, false, false, false};
unsigned long lastSeen[4] = {0, 0, 0, 0};
unsigned long lastCommand = 0;
String line = "";

void show(int road, char lamp) {
  digitalWrite(LAMPS[road][0], lamp == 'R' ? HIGH : LOW);
  digitalWrite(LAMPS[road][1], lamp == 'Y' ? HIGH : LOW);
  digitalWrite(LAMPS[road][2], lamp == 'G' ? HIGH : LOW);
}

void allRed() {
  for (int road = 0; road < 4; road++) show(road, 'R');
}

void handle(String text) {
  // Expected: L:GRRR (one letter per road)
  if (text.length() == 6 && text.startsWith("L:")) {
    for (int road = 0; road < 4; road++) show(road, text[2 + road]);
    lastCommand = millis();
  }
}

void setup() {
  Serial.begin(9600);
  for (int road = 0; road < 4; road++) {
    for (int lamp = 0; lamp < 3; lamp++) pinMode(LAMPS[road][lamp], OUTPUT);
    if (USE_SENSORS) pinMode(SENSORS[road], INPUT);
  }
  allRed();
  Serial.println("READY");
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\\n') {
      handle(line);
      line = "";
    } else if (c != '\\r') {
      line += c;
    }
  }

  // Safety: no word from the app for 5 seconds -> every road red
  if (millis() - lastCommand > 5000) allRed();

  if (USE_SENSORS) {
    for (int road = 0; road < 4; road++) {
      bool now = digitalRead(SENSORS[road]) == LOW;
      // Count each vehicle once, ignoring flicker shorter than 0.3 seconds
      if (now && !seen[road] && millis() - lastSeen[road] > 300) {
        lastSeen[road] = millis();
        Serial.print("V:");
        Serial.println(ROADS[road]);
      }
      seen[road] = now;
    }
  }
  delay(20);
}
`;
