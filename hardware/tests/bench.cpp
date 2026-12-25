// Host-only checks for the state machine in the ESP32 sketch.
#include "../ESP32Bench/Bench.h"
#include <assert.h>
#include <stdio.h>

int main() {
  const char* session = "ABCDEF0123456789";
  assert(Bench::validSession(session));
  assert(!Bench::validSession("abc"));
  assert(!Bench::validSession("0123456789abcdeG"));

  Bench b;
  b.hello(session, 1, 0);
  assert(b.state == Bench::Idle && !b.mission);
  assert(b.control("start", 0));
  assert(!b.upload(2, 0, 0, "EESS", 180, "E"));
  assert(b.upload(3, 0, 0, "NW", 180, "N"));
  assert(b.upload(4, 0, 0, "EX", 180, "E"));
  assert(b.upload(5, 0, 0, "", 180, "E"));
  assert(b.upload(6, 0, 0, "S", 19, "E"));
  assert(b.upload(7, 0, 0, "S", 1001, "E"));
  assert(b.upload(8, 0, 0, "S", 180, "?"));
  assert(b.upload(9, 499, 0, "S", 180, "E"));
  assert(b.mission == 2 && b.count == 4 && b.state == Bench::Ready);
  assert(!b.control("start", 0));
  assert(b.upload(10, 0, 0, "S", 180, "E"));
  b.tick(349);
  assert(b.step == 0);
  b.tick(350);
  assert(b.step == 1 && b.row == 0 && b.col == 1);
  assert(!b.control("pause", 400));
  b.tick(800);
  assert(b.step == 1);
  assert(!b.control("resume", 800));
  b.lastContact = 810;
  b.tick(1150);
  b.tick(1500);
  b.tick(1850);
  assert(b.state == Bench::Completed && b.step == 4 && b.row == 2 && b.col == 2);
  assert(b.control("resume", 1860));

  b.hello(session, 11, 2000);
  assert(!b.upload(12, 0, 0, "SEN", 180, "N"));
  assert(!b.control("start", 2000));
  assert(!b.control("stop", 2350));
  b.tick(2350);
  assert(!b.step && b.state == Bench::Stopped && b.control("resume", 2351));
  assert(!b.upload(13, 0, 0, "SEN", 180, "N"));
  assert(!b.control("start", 2400));
  b.tick(3500);
  assert(!b.step && b.state == Bench::Stopped && !b.session[0]);

  char path[2050];
  for (int i = 0; i < 2048; ++i) path[i] = i % 2 ? 'W' : 'E';
  path[2048] = 0;
  b.hello(session, 14, UINT32_MAX - 999u);
  assert(!b.upload(15, 0, 0, path, 1000, "N"));
  path[2048] = 'E';
  path[2049] = 0;
  assert(b.upload(16, 0, 0, path, 1000, "N"));
  assert(!b.expire(499) && b.expire(500));
  puts("ESP32 bench: host state machine checks passed");
}
