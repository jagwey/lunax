/** Pinned, so what runs is what was checked: arduino.cc's own checksums for this release. */
export const ARDUINO_CLI_VERSION = "1.6.1";

const ASSETS: Readonly<Record<string, { readonly file: string; readonly sha256: string }>> = {
  "linux-x64": {
    file: "Linux_64bit.tar.gz",
    sha256: "dfc19ec8da960ac5ab8b527a8964ce1ba9252b29bf025971c496efc3294f24c4",
  },
  "linux-arm64": {
    file: "Linux_ARM64.tar.gz",
    sha256: "99d1399218d0ff6979356c922a90758829537ca69835dc0cd85244cf6bb985c6",
  },
  "darwin-x64": {
    file: "macOS_64bit.tar.gz",
    sha256: "b8573ef13a7bac853028d70dcb286df98ca925f5f747c03f3f3adebf012c8271",
  },
  "darwin-arm64": {
    file: "macOS_ARM64.tar.gz",
    sha256: "cd697d98d9ae4453e20d3858cb10526180a6cf1d56bf410894ffaee74a8e1c72",
  },
  "win32-x64": {
    file: "Windows_64bit.zip",
    sha256: "af2575009a30a0e7963985322857c8ec2439f8ed026c06f293219ee314f99d87",
  },
  "win32-arm64": {
    file: "Windows_ARM64.zip",
    sha256: "f2d8984f87bc29b19fd6d0db12d43ddc67babb644a2571024a8a9c8adb894034",
  },
};

export interface ArduinoCliAsset {
  readonly url: string;
  readonly sha256: string;
  readonly executable: string;
  readonly zip: boolean;
}

export function arduinoCliAsset(platform: string, architecture: string): ArduinoCliAsset | null {
  const asset = ASSETS[`${platform}-${architecture}`];
  return asset === undefined
    ? null
    : {
        url: `https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_${asset.file}`,
        sha256: asset.sha256,
        executable: platform === "win32" ? "arduino-cli.exe" : "arduino-cli",
        zip: asset.file.endsWith(".zip"),
      };
}

/** Board packages Arduino's own index does not list. */
export const EXTRA_CORE_INDEXES: Readonly<Record<string, string>> = {
  "esp8266:esp8266": "https://arduino.esp8266.com/stable/package_esp8266com_index.json",
  "rp2040:rp2040":
    "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json",
};
