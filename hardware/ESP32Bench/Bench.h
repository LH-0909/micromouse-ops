#pragma once

// The bench advances a virtual position only. It has no motor or sensor driver.
#include <stdint.h>
#include <stddef.h>
#include <string.h>

struct Bench {
  enum State { Idle, Ready, Running, Paused, Stopped, Completed };
  static constexpr uint32_t timeoutMs = 1500;
  static constexpr uint32_t stepMs = 350;
  static constexpr size_t maxSteps = 2048;

  char session[17] = {};
  uint32_t lastId = 0, mission = 0, lastContact = 0, lastStep = 0;
  State state = Idle;
  int row = 0, col = 0, cellMm = 0;
  char heading = 'N';
  size_t step = 0, count = 0;
  char moves[maxSteps] = {};

  const char* stateName() const {
    static const char* const names[] = {"idle", "ready", "running", "paused", "stopped", "completed"};
    return names[state];
  }

  static bool validSession(const char* value) {
    return value && strlen(value) == 16 && strspn(value, "0123456789abcdefABCDEF") == 16;
  }

  static bool inBounds(int r, int c) {
    return r >= 0 && r < 500 && c >= 0 && c < 500;
  }

  static bool advance(char direction, int& r, int& c) {
    switch (direction) {
      case 'N': --r; break;
      case 'E': ++c; break;
      case 'S': ++r; break;
      case 'W': --c; break;
      default: return false;
    }
    return inBounds(r, c);
  }

  void stop() { state = Stopped; }

  void disconnect() {
    stop();
    session[0] = 0;  // Require a new hello even if the transport recovers.
  }

  bool expire(uint32_t now) {
    if (!session[0] || now - lastContact < timeoutMs) return false;
    disconnect();
    return true;
  }

  void hello(const char* value, uint32_t id, uint32_t now) {
    stop();
    memcpy(session, value, 17);
    lastId = id;
    lastContact = now;
    mission = 0;
    row = col = cellMm = 0;
    heading = 'N';
    step = count = 0;
    state = Idle;
  }

  const char* upload(uint32_t id, int r, int c, const char* path, int mm, const char* facing) {
    if (state == Running || state == Paused) return "stop before replacing a route";
    if (!inBounds(r, c) || mm < 20 || mm > 1000) return "invalid start or cell_mm";
    if (!facing || strlen(facing) != 1 || !strchr("NESW", facing[0])) return "invalid heading";
    const size_t n = path ? strlen(path) : 0;
    if (!n || n > maxSteps) return "invalid moves length";
    int checkRow = r, checkCol = c;
    for (size_t i = 0; i < n; ++i) {
      if (!advance(path[i], checkRow, checkCol)) return "invalid move or grid boundary";
    }
    // Commit only once every point in the submitted route has passed validation.
    memcpy(moves, path, n);
    count = n;
    step = 0;
    row = r;
    col = c;
    cellMm = mm;
    heading = facing[0];
    mission = id;
    state = Ready;
    return nullptr;
  }

  const char* control(const char* cmd, uint32_t now) {
    if (!strcmp(cmd, "stop")) {
      stop();
    } else if ((!strcmp(cmd, "start") && state == Ready) ||
               (!strcmp(cmd, "resume") && state == Paused)) {
      state = Running;
      lastStep = now;
    } else if (!strcmp(cmd, "pause") && state == Running) {
      state = Paused;
    } else {
      return "unsupported command or invalid state";
    }
    return nullptr;
  }

  void tick(uint32_t now) {
    if (expire(now) || !session[0] || state != Running || now - lastStep < stepMs) return;
    lastStep = now;
    heading = moves[step++];
    advance(heading, row, col);
    if (step == count) state = Completed;
  }
};
