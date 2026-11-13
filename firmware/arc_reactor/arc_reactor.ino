// Rei arc reactor. ESP32-S3, WS2812B ring (24-35 LEDs), 5V 2-3A supply.
// 330 ohm on the data line, 1000 uF across the strip, level shifter to 5V, diffuser case.
// Not built in CI. Libraries: Adafruit NeoPixel, ArduinoWebsockets, ArduinoJson, WiFi.
// If the socket is quiet for 3 seconds the ring falls back to idle.

#include <WiFi.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>
#include <Adafruit_NeoPixel.h>

const char* WIFI_SSID = "YOUR_WIFI";
const char* WIFI_PASS = "YOUR_PASS";
const char* REI_HOST = "192.168.1.10";
const uint16_t REI_PORT = 7777;
const char* REI_TOKEN = "PASTE_TOKEN";
const char* DEVICE_ID = "arc-1";  // add this id to rei/config.json allowlist

const int LED_PIN = 48;
const int LED_COUNT = 24;
const uint32_t SILENCE_MS = 3000;

Adafruit_NeoPixel ring(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
websockets::WebsocketsClient client;
uint32_t lastHeard = 0;
bool linked = false;

uint32_t colorFromHex(const char* hex, float brightness) {
  if (!hex || hex[0] != '#' || strlen(hex) < 7) return ring.Color(8, 20, 28);
  long value = strtol(hex + 1, nullptr, 16);
  uint8_t r = ((value >> 16) & 0xFF) * brightness;
  uint8_t g = ((value >> 8) & 0xFF) * brightness;
  uint8_t b = (value & 0xFF) * brightness;
  return ring.Color(r, g, b);
}

void showColor(uint32_t color) {
  for (int i = 0; i < LED_COUNT; i++) ring.setPixelColor(i, color);
  ring.show();
}

void idle() {
  showColor(ring.Color(8, 20, 28));
}

void onMessage(websockets::WebsocketsMessage message) {
  StaticJsonDocument<512> doc;
  if (deserializeJson(doc, message.data())) return;
  lastHeard = millis();
  linked = true;
  const char* color = doc["color"] | "#143042";
  float brightness = doc["brightness"] | 0.2f;
  showColor(colorFromHex(color, brightness));
}

void connectRei() {
  String path = String("/rei/devices/ws?rei_token=") + REI_TOKEN;
  if (!client.connect(REI_HOST, REI_PORT, path)) return;
  client.onMessage(onMessage);
  client.send("{\"v\":1,\"type\":\"hello\",\"id\":\"" + String(DEVICE_ID) + "\",\"kind\":\"arc_reactor\"}");
  lastHeard = millis();
  linked = true;
}

void setup() {
  ring.begin();
  idle();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(400);
  connectRei();
}

void loop() {
  if (client.available()) client.poll();
  else connectRei();
  if (linked && millis() - lastHeard > SILENCE_MS) {
    idle();  // disconnect fallback
    linked = false;
  }
  delay(20);
}
