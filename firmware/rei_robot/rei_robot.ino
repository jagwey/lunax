/* REI protocol reference for Arduino Mega 2560, ArduinoJson 7 + Servo.
 * NOT flashed or hardware-qualified. Actuators are disabled at compile time.
 * Review wiring, driver ratings and independent power-cut ESTOP before enabling.
 * A normally-closed ESTOP contact connects pin 26 to GND while healthy.
 * This input is additional supervision; it is not the actuator power cut.
 */
#include <ArduinoJson.h>
#include <Servo.h>
#include <math.h>

#define REI_ENABLE_ACTUATORS 0
#if !defined(__AVR_ATmega2560__)
#error "Reference pin map targets Mega 2560; review a new board map explicitly."
#endif
const uint8_t STOP_PIN = 26;
const uint8_t SERVO_PINS[] = {6, 7, 8, 9};
const uint8_t MOTOR_PWM[] = {4, 5};
const uint8_t MOTOR_DIR[] = {22, 23};
const uint8_t RGB_PINS[] = {10, 11, 12};
Servo servos[4];
int angles[] = {90, 90, 90, 90};
int motorSpeeds[] = {0, 0};
unsigned long motorEnds[] = {0, 0};
bool stopped = true;
bool led = false;
int rgb[] = {0, 0, 0};
String face = "idle";
char line[384];
size_t used = 0;
bool overflowed = false;
String recentIds[8];
uint8_t recentIndex = 0;
unsigned long lastCommand = 0, lastSensor = 0;

void stopOutputs() {
  stopped = true;
  led = false;
  digitalWrite(LED_BUILTIN, LOW);
  for (uint8_t i = 0; i < 2; i++) {
    motorSpeeds[i] = 0;
#if REI_ENABLE_ACTUATORS
    analogWrite(MOTOR_PWM[i], 0);
#endif
  }
#if REI_ENABLE_ACTUATORS
  for (uint8_t i = 0; i < 4; i++) servos[i].detach();
  for (uint8_t i = 0; i < 3; i++) analogWrite(RGB_PINS[i], 0);
#endif
  for (uint8_t i = 0; i < 3; i++) rgb[i] = 0;
}

void reply(const String &id, bool ok, const char *error = nullptr) {
  JsonDocument output;
  output["id"] = id;
  output["ack"] = ok;
  if (error) output["error"] = error;
  JsonObject state = output["state"].to<JsonObject>();
  state["estopped"] = stopped;
  state["face"] = face;
  state["led"] = led;
  state["actuators_enabled"] = bool(REI_ENABLE_ACTUATORS);
  for (uint8_t i = 0; i < 4; i++) state["servos"][String(i)] = angles[i];
  for (uint8_t i = 0; i < 2; i++) state["motors"][String(i)] = motorSpeeds[i];
  JsonArray colors = state["rgb"].to<JsonArray>();
  for (int color : rgb) colors.add(color);
  serializeJson(output, Serial);
  Serial.println();
}

bool integer(JsonVariantConst value, int low, int high) {
  return value.is<int>() && !value.is<bool>() && value.as<int>() >= low && value.as<int>() <= high;
}

void processLine() {
  JsonDocument request;
  DeserializationError error = deserializeJson(request, line, used, DeserializationOption::NestingLimit(4));
  if (error || !request["id"].is<const char *>() || !request["command"].is<const char *>() ||
      !request["arguments"].is<JsonObject>()) return;
  String id = request["id"].as<String>();
  String command = request["command"].as<String>();
  if (id.length() != 32 || command.length() > 12) return;
  for (uint8_t i = 0; i < 32; i++) if (!isHexadecimalDigit(id[i])) return;
  // Duplicate IDs never re-execute an output command. Host never retries.
  for (const String &recent : recentIds) if (recent == id) { reply(id, false, "duplicate"); return; }
  recentIds[recentIndex] = id;
  recentIndex = (recentIndex + 1) % 8;
  JsonObjectConst args = request["arguments"].as<JsonObjectConst>();
  if (command == "status" && args.size() == 0) {
    lastCommand = millis(); reply(id, true); return;
  }
  if (command == "estop" && args.size() == 0) {
    stopOutputs(); reply(id, true); return;
  }
  if (command == "reset" && args.size() == 0) {
    if (digitalRead(STOP_PIN) != LOW) { reply(id, false, "physical_stop_open"); return; }
    stopped = false; lastCommand = millis(); reply(id, true); return;
  }
  if (stopped) { reply(id, false, "estopped"); return; }
  bool valid = false;
  if (command == "face" && args.size() == 1 && args["state"].is<const char *>()) {
    String value = args["state"].as<String>();
    valid = value == "idle" || value == "listening" || value == "thinking" ||
            value == "speaking" || value == "error" || value == "sleeping";
    if (valid) face = value;
  } else if (command == "led" && args.size() == 1 && args["value"].is<bool>()) {
    led = args["value"].as<bool>(); digitalWrite(LED_BUILTIN, led ? HIGH : LOW); valid = true;
  } else if (command == "rgb" && args.size() == 3 && integer(args["r"], 0, 255) &&
             integer(args["g"], 0, 255) && integer(args["b"], 0, 255)) {
#if REI_ENABLE_ACTUATORS
    rgb[0] = args["r"]; rgb[1] = args["g"]; rgb[2] = args["b"];
    for (uint8_t i = 0; i < 3; i++) analogWrite(RGB_PINS[i], rgb[i]);
    valid = true;
#endif
  } else if (command == "servo" && args.size() == 2 && integer(args["channel"], 0, 3) &&
             integer(args["angle"], 45, 135)) {
#if REI_ENABLE_ACTUATORS
    int channel = args["channel"], angle = args["angle"];
    servos[channel].write(angle);
    if (!servos[channel].attached()) servos[channel].attach(SERVO_PINS[channel]);
    angles[channel] = angle; valid = true;
#endif
  } else if (command == "motor" && args.size() == 3 && integer(args["channel"], 0, 1) &&
             args["speed"].is<float>() && !args["speed"].is<bool>() &&
             isfinite(args["speed"].as<float>()) && fabs(args["speed"].as<float>()) <= 35 &&
             integer(args["duration_ms"], 1, 1000)) {
#if REI_ENABLE_ACTUATORS
    int channel = args["channel"];
    float speed = args["speed"];
    analogWrite(MOTOR_PWM[channel], 0);  // disable before changing direction
    digitalWrite(MOTOR_DIR[channel], speed < 0 ? LOW : HIGH);
    analogWrite(MOTOR_PWM[channel], int(fabs(speed) * 255 / 100));
    motorSpeeds[channel] = int(speed);
    motorEnds[channel] = millis() + args["duration_ms"].as<int>(); valid = true;
#endif
  }
  if (valid) lastCommand = millis();
  reply(id, valid, valid ? nullptr : "unsupported_or_invalid");
}

void setup() {
  pinMode(STOP_PIN, INPUT_PULLUP);
  pinMode(LED_BUILTIN, OUTPUT);
#if REI_ENABLE_ACTUATORS
  for (uint8_t i = 0; i < 2; i++) { pinMode(MOTOR_PWM[i], OUTPUT); pinMode(MOTOR_DIR[i], OUTPUT); }
  for (uint8_t i = 0; i < 3; i++) pinMode(RGB_PINS[i], OUTPUT);
#endif
  stopOutputs();
  Serial.begin(115200);
}

void loop() {
  unsigned long now = millis();
  if (digitalRead(STOP_PIN) != LOW || (!stopped && now - lastCommand > 1500)) stopOutputs();
  for (uint8_t i = 0; i < 2; i++) {
    if (motorSpeeds[i] != 0 && (long)(now - motorEnds[i]) >= 0) {
      motorSpeeds[i] = 0;
#if REI_ENABLE_ACTUATORS
      analogWrite(MOTOR_PWM[i], 0);
#endif
    }
  }
  // Bounded work per loop keeps physical stop sampling independent of flood input.
  for (uint8_t n = 0; n < 32 && Serial.available(); n++) {
    char c = Serial.read();
    if (c == '\n') {
      if (!overflowed && used) processLine();
      used = 0; overflowed = false;
    } else if (used < sizeof(line) - 1 && !overflowed) {
      line[used++] = c;
    } else overflowed = true;
  }
  if (now - lastSensor >= 1000) {
    lastSensor = now;
    JsonDocument event;
    event["event"] = "sensor";
    event["values"]["uptime_ms"] = now;
    event["values"]["analog_a0_raw"] = analogRead(A0);
    serializeJson(event, Serial); Serial.println();
  }
}
