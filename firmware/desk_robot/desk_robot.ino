// Rei desk robot. ESP32-S3, 2x MG90S on a PCA9685, GC9A01 round face.
// Servos need their own 5V supply, not the ESP32 3V3 pin. Common ground with the board.
// Not built in CI. Libraries: Adafruit PWM Servo Driver, Adafruit GC9A01A, ArduinoWebsockets, ArduinoJson.

#include <WiFi.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include <Adafruit_GFX.h>
#include <Adafruit_GC9A01A.h>

const char* WIFI_SSID = "YOUR_WIFI";
const char* WIFI_PASS = "YOUR_PASS";
const char* REI_HOST = "192.168.1.10";
const uint16_t REI_PORT = 7777;
const char* REI_TOKEN = "PASTE_TOKEN";
const char* DEVICE_ID = "robot-1";

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver();
#define TFT_CS 10
#define TFT_DC 9
#define TFT_RST 8
Adafruit_GC9A01A tft(TFT_CS, TFT_DC, TFT_RST);
websockets::WebsocketsClient client;

const int SERVOMIN = 150;
const int SERVOMAX = 600;
bool stopped = true;

int pulse(int degrees) {
  degrees = constrain(degrees, 0, 180);
  return map(degrees, 0, 180, SERVOMIN, SERVOMAX);
}

void center() {
  stopped = true;
  pwm.setPWM(0, 0, pulse(90));
  pwm.setPWM(1, 0, pulse(90));
}

void eyes(const char* expression) {
  tft.fillScreen(GC9A01A_BLACK);
  uint16_t color = GC9A01A_WHITE;
  if (expression && strcmp(expression, "alert") == 0) color = GC9A01A_RED;
  tft.fillCircle(90, 120, 18, color);
  tft.fillCircle(150, 120, 18, color);
}

void onMessage(websockets::WebsocketsMessage message) {
  StaticJsonDocument<768> doc;
  if (deserializeJson(doc, message.data())) return;
  if (doc["type"] == "state" && doc["hard_mute"]) {
    center();
    return;
  }
  const char* mode = doc["mode"] | "idle";
  JsonObject pose = doc["pose"];
  if (!pose.isNull()) {
    stopped = pose["stopped"] | false;
    if (!stopped) {
      pwm.setPWM(0, 0, pulse(pose["pan"] | 90));
      pwm.setPWM(1, 0, pulse(pose["tilt"] | 90));
    } else center();
    eyes(pose["expression"] | "blink");
  } else {
    eyes(mode);
  }
}

void setup() {
  Wire.begin();
  pwm.begin();
  pwm.setPWMFreq(50);
  center();
  tft.begin();
  eyes("blink");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(400);
  String path = String("/rei/devices/ws?rei_token=") + REI_TOKEN;
  if (client.connect(REI_HOST, REI_PORT, path)) {
    client.onMessage(onMessage);
    client.send("{\"v\":1,\"type\":\"hello\",\"id\":\"" + String(DEVICE_ID) + "\",\"kind\":\"desk_robot\"}");
  }
}

void loop() {
  if (client.available()) client.poll();
  delay(20);
}
