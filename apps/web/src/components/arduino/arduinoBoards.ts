import { msg } from "gt-react";

import boardNames from "./arduinoBoardNames.json";

/** Pins that are safe on a board for the lessons: none of them boots, flashes or talks over USB. */
interface LessonPins {
  readonly led: string;
  readonly button: string;
  readonly analog: string;
  readonly trigger: string;
  readonly echo: string;
  readonly servo: string;
  readonly buzzer: string;
}

interface BoardProfile {
  /** The board pin that carries the supply its other pins can stand. */
  readonly power: "5V" | "3V3";
  /** What a servo or another 5 V part hangs on. */
  readonly usbPower: string;
  readonly analogMax: number;
  readonly pins: LessonPins;
}

export interface ArduinoBoard extends BoardProfile {
  readonly fqbn: string;
  readonly name: string;
  readonly group: ArduinoBoardGroup;
  /** The pins suit the chip, but nobody checked that this board brings each of them out. */
  readonly typicalPins?: boolean;
  /** Other ways people write the name, for the search. */
  readonly aliases?: string;
}

export const ARDUINO_BOARD_GROUPS = {
  arduino: msg("Arduino"),
  esp32: msg("ESP32"),
  s3: msg("ESP32-S3"),
  esp32New: msg("ESP32-S2, C3, C5, C6, H2 and P4"),
  esp8266: msg("ESP8266"),
  pico: msg("Raspberry Pi Pico"),
  more: msg("More boards"),
};
export type ArduinoBoardGroup = keyof typeof ARDUINO_BOARD_GROUPS;

const pins = (
  led: string,
  button: string,
  analog: string,
  trigger: string,
  echo: string,
  servo: string,
  buzzer: string,
): LessonPins => ({ led, button, analog, trigger, echo, servo, buzzer });

const UNO_PINS = pins("9", "2", "A0", "7", "8", "6", "4");
const XIAO_PINS = pins("D10", "D3", "A1", "D4", "D5", "D10", "D2");

const AVR: BoardProfile = { power: "5V", usbPower: "5V", analogMax: 1023, pins: UNO_PINS };
const ARM: BoardProfile = { ...AVR, power: "3V3" };
const ESP32: BoardProfile = {
  power: "3V3",
  usbPower: "VIN",
  analogMax: 4095,
  pins: pins("18", "19", "34", "26", "27", "13", "25"),
};
/** Clear of the flash and of GPIO35 to 37, which modules with octal PSRAM keep for themselves. */
const S3: BoardProfile = {
  ...ESP32,
  usbPower: "5V",
  pins: pins("4", "5", "1", "6", "7", "15", "16"),
};
const S2 = S3;
const C3: BoardProfile = { ...S3, pins: pins("4", "5", "0", "6", "7", "10", "3") };
const C5: BoardProfile = { ...S3, pins: pins("8", "9", "1", "10", "0", "23", "24") };
const C6: BoardProfile = { ...S3, pins: pins("18", "19", "0", "20", "21", "22", "23") };
const H2: BoardProfile = { ...S3, pins: pins("10", "11", "1", "12", "4", "5", "22") };
const P4: BoardProfile = { ...S3, pins: pins("21", "22", "20", "23", "32", "33", "5") };
const ESP8266: BoardProfile = {
  power: "3V3",
  usbPower: "VIN",
  analogMax: 1023,
  pins: pins("D5", "D2", "A0", "D1", "D6", "D7", "D5"),
};
const PICO: BoardProfile = {
  power: "3V3",
  usbPower: "VBUS",
  analogMax: 1023,
  pins: pins("15", "14", "A0", "16", "17", "18", "19"),
};

type BoardEntry = readonly [
  fqbn: string,
  name: string,
  more?: Partial<BoardProfile> & Pick<ArduinoBoard, "typicalPins" | "aliases">,
];
const group = (
  name: ArduinoBoardGroup,
  profile: BoardProfile,
  entries: ReadonlyArray<BoardEntry>,
): ReadonlyArray<ArduinoBoard> =>
  entries.map(([fqbn, label, more]) => ({ ...profile, ...more, fqbn, name: label, group: name }));

const PARTITIONS: Readonly<Record<number, string>> = {
  2: "minimal",
  4: "default",
  8: "default_8MB",
  16: "app3M_fat9M_16MB",
  32: "app5M_fat24M_32MB",
};

interface ModuleFamily {
  readonly board: string;
  readonly chip: string;
  /** The PSRAM option for a size in MB: octal parts need another driver than quad ones. */
  readonly psram: (size: number) => string;
}

/**
 * One entry per memory size a module is sold in. The size is printed on its metal lid: N16R8 is
 * 16 MB of flash and 8 MB of PSRAM. A wrong one boots in a loop or hides half the memory.
 * Sizes that need the very same options share an entry, which names them both.
 */
const modules = (
  { board, chip, psram }: ModuleFamily,
  sizes: ReadonlyArray<
    readonly [flash: number, ram: number | ReadonlyArray<number>, more?: string]
  >,
): ReadonlyArray<BoardEntry> =>
  sizes.map(([flash, ram, more]) => {
    const rams = [ram].flat();
    const [first = 0] = rams;
    const code = rams.map((size) => `N${flash}${size > 0 ? `R${size}` : ""}`).join(" / ");
    const options = [
      `FlashSize=${flash}M`,
      ...(first > 0 ? [`PSRAM=${psram(first)}`] : []),
      `PartitionScheme=${PARTITIONS[flash]}`,
      ...(more === undefined ? [] : [more]),
    ];
    return [
      `esp32:esp32:${board}:${options.join(",")}`,
      `${chip} ${code}`,
      {
        aliases: rams
          .map(
            (size) =>
              `R${size}N${flash} R${size}M${flash} M${flash}R${size} ${flash}MB ${size}MB PSRAM`,
          )
          .join(" "),
      },
    ];
  });

const quad = () => "enabled";
const S3_MODULE: ModuleFamily = {
  board: "esp32s3",
  chip: "ESP32-S3",
  psram: (size) => (size >= 8 ? "opi" : "enabled"),
};

export const ARDUINO_BOARDS: ReadonlyArray<ArduinoBoard> = [
  ...group("arduino", AVR, [
    ["arduino:avr:uno", "Arduino Uno", { aliases: "R3 ATmega328P CH340" }],
    ["arduino:avr:nano", "Arduino Nano", { aliases: "ATmega328P" }],
    [
      "arduino:avr:nano:cpu=atmega328old",
      "Arduino Nano (old bootloader)",
      { aliases: "CH340 clone klon" },
    ],
    ["arduino:avr:mega", "Arduino Mega 2560", { aliases: "ATmega2560" }],
    ["arduino:avr:leonardo", "Arduino Leonardo", { aliases: "ATmega32U4" }],
    ["arduino:avr:micro", "Arduino Micro / Pro Micro", { aliases: "ATmega32U4" }],
    ["arduino:avr:pro:cpu=16MHzatmega328", "Arduino Pro Mini 5 V", { usbPower: "RAW" }],
    [
      "arduino:avr:pro:cpu=8MHzatmega328",
      "Arduino Pro Mini 3.3 V",
      { power: "3V3", usbPower: "RAW" },
    ],
    ["arduino:megaavr:nona4809", "Arduino Nano Every", { aliases: "ATmega4809" }],
    ["arduino:megaavr:uno2018", "Arduino Uno WiFi Rev2", { aliases: "ATmega4809" }],
    ["arduino:renesas_uno:unor4wifi", "Arduino UNO R4 WiFi"],
    ["arduino:renesas_uno:minima", "Arduino UNO R4 Minima"],
    ["arduino:renesas_uno:nanor4", "Arduino Nano R4"],
  ]),
  ...group("arduino", ARM, [
    [
      "esp32:esp32:nano_nora",
      "Arduino Nano ESP32",
      {
        usbPower: "VBUS",
        analogMax: 4095,
        pins: pins("D9", "D2", "A0", "D7", "D8", "D6", "D4"),
      },
    ],
    ["arduino:samd:nano_33_iot", "Arduino Nano 33 IoT", { usbPower: "VUSB" }],
    ["arduino:mbed_nano:nano33ble", "Arduino Nano 33 BLE", { usbPower: "VUSB", aliases: "Sense" }],
    ["arduino:mbed_nano:nanorp2040connect", "Arduino Nano RP2040 Connect", { usbPower: "VUSB" }],
    ["arduino:samd:arduino_zero_native", "Arduino Zero"],
    ["arduino:samd:mkrwifi1010", "Arduino MKR WiFi 1010"],
    ["arduino:sam:arduino_due_x_dbg", "Arduino Due"],
    ["arduino:mbed_giga:giga", "Arduino Giga R1 WiFi"],
  ]),
  ...group("esp32", ESP32, [
    [
      "esp32:esp32:esp32",
      "ESP32 Dev Module",
      { aliases: "WROOM-32 WROOM-32E DevKitC 30 pin 38 pin 4MB N4" },
    ],
    ...modules({ board: "esp32", chip: "ESP32", psram: quad }, [
      [8, 0],
      [16, 0],
      [4, [2, 8]],
      [8, 8],
      [16, 8],
    ]).map(([fqbn, name, more]): BoardEntry => [
      fqbn,
      name,
      { ...more, aliases: `${more?.aliases ?? ""} WROOM WROVER` },
    ]),
    ["esp32:esp32:esp32doit-devkit-v1", "DOIT ESP32 DevKit V1", { aliases: "30 pin" }],
    ["esp32:esp32:nodemcu-32s", "NodeMCU-32S"],
    ["esp32:esp32:d1_mini32", "Wemos D1 mini ESP32", { usbPower: "5V", aliases: "MH-ET LIVE" }],
    ["esp32:esp32:lolin32-lite", "LOLIN32 Lite", { usbPower: "5V" }],
    [
      "esp32:esp32:esp32cam",
      "ESP32-CAM (AI Thinker)",
      { usbPower: "5V", pins: pins("13", "14", "15", "13", "14", "13", "14") },
    ],
    [
      "esp32:esp32:jczn_2432s028r",
      "ESP32-2432S028R (Cheap Yellow Display)",
      { pins: pins("27", "22", "35", "27", "22", "27", "27"), aliases: "CYD 2.8 TFT" },
    ],
    [
      "esp32:esp32:lilygo_t_display",
      "LilyGO T-Display",
      { usbPower: "5V", pins: pins("25", "26", "32", "27", "33", "13", "17"), aliases: "TTGO" },
    ],
    ["esp32:esp32:heltec_wifi_lora_32_V2", "Heltec WiFi LoRa 32 V2", { typicalPins: true }],
    ["esp32:esp32:m5stack_core2", "M5Stack Core2", { typicalPins: true }],
    ["esp32:esp32:m5stack_stickc_plus2", "M5StickC Plus2", { typicalPins: true }],
  ]),
  ...group("s3", S3, [
    ["esp32:esp32:esp32s3", "ESP32-S3 Dev Module", { aliases: "WROOM-1 DevKitC-1 N4 4MB" }],
    ...modules(S3_MODULE, [
      [8, 0],
      [16, 0],
      [4, 2],
      [8, 2],
      [16, 2],
      [4, 8],
      [8, 8],
      [16, [8, 16]],
    ]),
    ...modules({ ...S3_MODULE, board: "esp32s3-octal" }, [[32, [8, 16], "FlashMode=opi"]]),
    ["esp32:esp32:XIAO_ESP32S3", "Seeed XIAO ESP32S3", { pins: XIAO_PINS, aliases: "Sense N8R8" }],
    ["esp32:esp32:waveshare_esp32_s3_zero", "Waveshare ESP32-S3-Zero", { typicalPins: true }],
    ["esp32:esp32:lolin_s3_mini", "LOLIN S3 Mini", { typicalPins: true }],
    ["esp32:esp32:lilygo_t_display_s3", "LilyGO T-Display-S3", { typicalPins: true }],
    [
      "esp32:esp32:heltec_wifi_lora_32_V3",
      "Heltec WiFi LoRa 32 V3",
      { pins: pins("4", "5", "2", "6", "7", "47", "48") },
    ],
    ["esp32:esp32:m5stack_cardputer", "M5Stack Cardputer", { typicalPins: true }],
    ["esp32:esp32:m5stack_atoms3", "M5Stack AtomS3", { typicalPins: true }],
  ]),
  ...group("esp32New", S2, [
    ["esp32:esp32:esp32s2", "ESP32-S2 Dev Module", { aliases: "N4 4MB" }],
    ...modules({ board: "esp32s2", chip: "ESP32-S2", psram: quad }, [
      [4, 2],
      [8, 0],
      [16, 0],
    ]),
    ["esp32:esp32:lolin_s2_mini", "LOLIN S2 Mini"],
  ]),
  ...group("esp32New", C3, [
    ["esp32:esp32:esp32c3", "ESP32-C3 Dev Module", { aliases: "N4 4MB" }],
    ...modules({ board: "esp32c3", chip: "ESP32-C3", psram: quad }, [
      [8, 0],
      [16, 0],
    ]),
    ["esp32:esp32:makergo_c3_supermini", "ESP32-C3 SuperMini"],
    ["esp32:esp32:XIAO_ESP32C3", "Seeed XIAO ESP32C3", { pins: XIAO_PINS }],
  ]),
  ...group("esp32New", C5, [
    ["esp32:esp32:esp32c5", "ESP32-C5 Dev Module", { aliases: "WiFi 6 5 GHz" }],
    ...modules({ board: "esp32c5", chip: "ESP32-C5", psram: quad }, [
      [8, 4],
      [16, 8],
    ]),
  ]),
  ...group("esp32New", C6, [
    ["esp32:esp32:esp32c6", "ESP32-C6 Dev Module", { aliases: "N4 4MB Zigbee Thread WiFi 6" }],
    ...modules({ board: "esp32c6", chip: "ESP32-C6", psram: quad }, [
      [8, 0],
      [16, 0],
    ]),
    ["esp32:esp32:makergo_c6_supermini", "ESP32-C6 SuperMini", { typicalPins: true }],
    ["esp32:esp32:XIAO_ESP32C6", "Seeed XIAO ESP32C6", { pins: XIAO_PINS }],
  ]),
  ...group("esp32New", H2, [
    ["esp32:esp32:esp32h2", "ESP32-H2 Dev Module", { aliases: "N4 4MB Zigbee Thread" }],
  ]),
  ...group("esp32New", P4, [
    ["esp32:esp32:esp32p4", "ESP32-P4 Dev Module", { typicalPins: true }],
    ...modules({ board: "esp32p4", chip: "ESP32-P4", psram: quad }, [[16, 32]]).map(
      ([fqbn, name, more]): BoardEntry => [fqbn, name, { ...more, typicalPins: true }],
    ),
  ]),
  ...group("esp8266", ESP8266, [
    ["esp8266:esp8266:nodemcuv2", "NodeMCU (ESP8266)", { aliases: "ESP-12E V2 V3 LoLin" }],
    ["esp8266:esp8266:d1_mini", "Wemos D1 mini", { usbPower: "5V" }],
    ["esp8266:esp8266:d1_mini_pro", "Wemos D1 mini Pro", { usbPower: "5V", aliases: "16MB" }],
    ["esp8266:esp8266:d1", "Wemos D1 R1", { usbPower: "5V", typicalPins: true }],
    [
      "esp8266:esp8266:generic",
      "ESP-01 / ESP-12 (generic ESP8266)",
      {
        typicalPins: true,
        aliases: "ESP-01S ESP-07",
        pins: pins("14", "4", "A0", "5", "12", "13", "14"),
      },
    ],
  ]),
  ...group("pico", PICO, [
    ["arduino:mbed_rp2040:pico", "Raspberry Pi Pico", { aliases: "RP2040 H" }],
    ["rp2040:rp2040:rpipicow", "Raspberry Pi Pico W", { aliases: "RP2040 WH" }],
    ["rp2040:rp2040:rpipico2", "Raspberry Pi Pico 2", { aliases: "RP2350" }],
    ["rp2040:rp2040:rpipico2w", "Raspberry Pi Pico 2 W", { aliases: "RP2350" }],
    ["rp2040:rp2040:waveshare_rp2040_zero", "Waveshare RP2040-Zero", { typicalPins: true }],
    ["rp2040:rp2040:seeed_xiao_rp2040", "Seeed XIAO RP2040", { usbPower: "5V", pins: XIAO_PINS }],
  ]),
];

export const DEFAULT_ARDUINO_BOARD = ARDUINO_BOARDS[0]!;

const CHIP_PROFILES: Readonly<Record<string, BoardProfile>> = {
  avr: AVR,
  arduino5v: AVR,
  arduino3v3: ARM,
  esp32: ESP32,
  esp32s3: S3,
  esp32s2: S2,
  esp32c3: C3,
  esp32c5: C5,
  esp32c6: C6,
  esp32h2: H2,
  esp32p4: P4,
  // Only some ESP8266 boards define the D names; the numbers build everywhere.
  esp8266: { ...ESP8266, pins: pins("14", "4", "A0", "5", "12", "13", "14") },
  rp2040: PICO,
};

const listed = new Set(ARDUINO_BOARDS.map((board) => board.fqbn));

/** Every other board the support packages know, by the name they give it. */
export const MORE_ARDUINO_BOARDS: ReadonlyArray<ArduinoBoard> = boardNames.flatMap(
  ({ core, chip, boards }) =>
    Object.entries(boards)
      .map(([id, name]): ArduinoBoard => ({
        ...(CHIP_PROFILES[chip] ?? AVR),
        fqbn: `${core}:${id}`,
        name,
        group: "more",
        typicalPins: true,
      }))
      .filter((board) => !listed.has(board.fqbn)),
);

/** The board package, `vendor:architecture`, that a board belongs to. */
export const coreOf = (fqbn: string): string => fqbn.split(":").slice(0, 2).join(":");

/** A board's name without its options, such as memory sizes. */
export const plainBoard = (fqbn: string): string => fqbn.split(":").slice(0, 3).join(":");

/** The catalogue's board, also for a name that carries options it does not list. */
export const boardOf = (fqbn: string): ArduinoBoard | undefined => {
  const find = (name: string) =>
    ARDUINO_BOARDS.find((board) => board.fqbn === name) ??
    MORE_ARDUINO_BOARDS.find((board) => board.fqbn === name);
  return find(fqbn) ?? find(plainBoard(fqbn));
};

/**
 * The board a port names itself to be. An ESP32 on its own USB plug only says that it is one of
 * the family, which no sketch can be built for.
 */
export const boardOnPort = (port: { readonly fqbn: string | null } | null): string | null =>
  port === null || port.fqbn === null || port.fqbn.endsWith(":esp32_family") ? null : port.fqbn;

const squeeze = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
const searchTexts = new Map<ArduinoBoard, string>();
const searchTextOf = (board: ArduinoBoard): string => {
  const known = searchTexts.get(board);
  if (known !== undefined) return known;
  const text = squeeze(`${board.name} ${board.aliases ?? ""} ${board.fqbn}`);
  searchTexts.set(board, text);
  return text;
};

const SEARCH_LIMIT = 80;

/** The usual boards while nothing is typed; with a query, every board that holds all its words. */
export function findBoards(query: string): ReadonlyArray<ArduinoBoard> {
  const words = query.split(/\s+/).map(squeeze).filter(Boolean);
  if (words.length === 0) return ARDUINO_BOARDS;
  const matches = (board: ArduinoBoard) => {
    const text = searchTextOf(board);
    return words.every((word) => text.includes(word));
  };
  return [...ARDUINO_BOARDS, ...MORE_ARDUINO_BOARDS].filter(matches).slice(0, SEARCH_LIMIT);
}
