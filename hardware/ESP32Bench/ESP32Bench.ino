// MICROMOUSE OPS: ESP32 protocol bench. All measurements and movement are virtual.
#include <Arduino.h>
#include <ArduinoJson.h>
#include "Bench.h"

#ifndef BENCH_USE_WIFI
#define BENCH_USE_WIFI 0
#endif
#if BENCH_USE_WIFI
#include <WiFi.h>
#include <lwip/sockets.h>
#include <BenchWiFiLocal.h>  // Keep this private header outside the web root.
static WiFiServer server(9412);
static WiFiClient peer;
static bool listening = false, attached = false;
static uint32_t acceptedAt = 0;
#endif

static Bench bench;
static char line[3072];
static size_t used = 0;
static bool discard = false;
static uint32_t sentAt = 0;

static void closeLink() {
  bench.disconnect();
  used = 0;
  discard = false;
#if BENCH_USE_WIFI
  peer.stop();
  attached = false;
#endif
}

static Stream* currentLink(uint32_t now) {
#if BENCH_USE_WIFI
  if (WiFi.status() != WL_CONNECTED) {
    if (attached) closeLink();
    if (listening) server.end();
    listening = false;
    return nullptr;
  }
  if (!listening) {
    server.begin();
    listening = true;
    Serial.print("ESP32 bench TCP 9412 at ");
    Serial.println(WiFi.localIP());
  }
  if (attached && (!peer.connected() ||
                   (!bench.session[0] && now - acceptedAt >= Bench::timeoutMs))) closeLink();
  WiFiClient next = server.accept();
  if (next) {
    if (attached) {
      next.stop();
    } else {
      peer = next;
      peer.setNoDelay(true);
      attached = true;
      acceptedAt = now;
    }
  }
  return attached ? &peer : nullptr;
#else
  (void)now;
  return &Serial;
#endif
}

static void transmit(const JsonDocument& doc) {
  char packet[512];
  const size_t len = serializeJson(doc, packet, sizeof(packet));
  if (doc.overflowed() || len >= sizeof(packet)) {
    closeLink();
    return;
  }
  packet[len] = '\n';
#if BENCH_USE_WIFI
  // Never wait for a blocked Wi-Fi receiver while a mission is running.
  if (send(peer.fd(), packet, len + 1, MSG_DONTWAIT) != static_cast<int>(len + 1)) closeLink();
#else
  if (Serial.write(reinterpret_cast<const uint8_t*>(packet), len + 1) != len + 1) closeLink();
#endif
}

static void acknowledge(uint32_t id, const char* error) {
  JsonDocument out;
  out["type"] = "ack";
  out["session"] = bench.session;
  out["id"] = id;
  out["ok"] = !error;
  out["device"] = "ESP32 bench";
  out["simulated"] = true;
  if (error) out["error"] = error;
  transmit(out);
}

static void telemetry() {
  JsonDocument out;
  out["type"] = "telemetry";
  out["session"] = bench.session;
  out["mission"] = bench.mission;
  out["state"] = bench.stateName();
  out["step"] = bench.step;
  out["simulated"] = true;
  JsonArray pos = out["position"].to<JsonArray>();
  pos.add(bench.row);
  pos.add(bench.col);
  // Synthetic sensor payloads. Each virtual encoder counts one tick per mm.
  JsonArray encoders = out["encoders"].to<JsonArray>();
  encoders.add(bench.step * bench.cellMm);
  encoders.add(bench.step * bench.cellMm);
  JsonArray imu = out["imu"].to<JsonArray>();
  imu.add(0);
  imu.add(0);
  static const char headings[] = "NESW";
  imu.add(90 * (strchr(headings, bench.heading) - headings));
  JsonArray ranges = out["ranges_mm"].to<JsonArray>();
  ranges.add(90);
  ranges.add(350);
  ranges.add(90);
  out["battery_v"] = 4.1;
  transmit(out);
}

static const char* stringField(JsonVariantConst field) {
  if (!field.is<const char*>()) return nullptr;
  const JsonString value = field.as<JsonString>();
  return value.c_str() && strlen(value.c_str()) == value.size() ? value.c_str() : nullptr;
}

static const char* acceptRoute(JsonObjectConst obj, uint32_t id) {
  JsonArrayConst start = obj["start"].as<JsonArrayConst>();
  if (start.size() != 2 || !start[0].is<int>() || !start[1].is<int>() ||
      !obj["cell_mm"].is<int>()) return "missing integer coordinates or cell_mm";
  return bench.upload(id, start[0].as<int>(), start[1].as<int>(), stringField(obj["moves"]),
                      obj["cell_mm"].as<int>(), stringField(obj["heading"]));
}

static void handleFrame(size_t len) {
  JsonDocument input;
  if (deserializeJson(input, line, len, DeserializationOption::NestingLimit(3))) return;
  JsonObjectConst obj = input.as<JsonObjectConst>();
  const char* session = stringField(obj["session"]);
  const char* cmd = stringField(obj["cmd"]);
  if (!cmd || !Bench::validSession(session) || !obj["id"].is<uint32_t>()) return;
  const uint32_t id = obj["id"].as<uint32_t>();
  if (!id) return;
  const uint32_t now = millis();
  if (bench.expire(now)) {
    closeLink();
    return;
  }
  const char* error = nullptr;
  if (!strcmp(cmd, "hello")) {
    bench.hello(session, id, now);
  } else {
    if (strcmp(session, bench.session)) return;
    if (id <= bench.lastId && strcmp(cmd, "stop")) {
      if (strcmp(cmd, "ping")) acknowledge(id, "stale command id");
      return;
    }
    if (id > bench.lastId) bench.lastId = id;
    if (!strcmp(cmd, "ping")) {
      bench.lastContact = now;
      return;
    }
    error = !strcmp(cmd, "upload") ? acceptRoute(obj, id) : bench.control(cmd, now);
    if (!error) bench.lastContact = now;
  }
  acknowledge(id, error);
  sentAt = now - 200;  // Publish the new state immediately after the ACK.
}

void setup() {
  Serial.begin(115200);
#if BENCH_USE_WIFI
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(BENCH_SSID, BENCH_PASSWORD);
#endif
}

void loop() {
  const uint32_t now = millis();
  if (bench.expire(now)) closeLink();
  Stream* input = currentLink(now);
  if (!input) { delay(1); return; }

  // Consume complete commands before advancing. Oversize frames are discarded
  // through the next LF, so a suffix cannot become a second command.
  for (unsigned i = 0; i < sizeof(line) && input->available(); ++i) {
    int ch = input->read();
    if (ch < 0) break;
    if (ch == '\n') {
      if (used && !discard) handleFrame(used);
      used = 0;
      discard = false;
    } else if (used == sizeof(line) || ch == '\0') {
      discard = true;
    } else if (!discard) {
      line[used++] = static_cast<char>(ch);
    }
  }
  const uint32_t afterRead = millis();
  if (bench.expire(afterRead)) closeLink();
  if (bench.session[0] && !input->available()) bench.tick(afterRead);
  if (bench.session[0] && afterRead - sentAt >= 200) {
    sentAt = afterRead;
    telemetry();
  }
  delay(1);
}
