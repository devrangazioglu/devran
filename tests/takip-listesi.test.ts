/** Takip listesi: açık ekle/çıkar ve kimlik temizliği. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { toggleWatchlist } from "../lib/users";
import { fileStore } from "../lib/users-file";
import { buildUser, normalizeWatchlist } from "../lib/users-shared";

let dizin = "";
before(async () => {
  dizin = await mkdtemp(join(tmpdir(), "fibonex-takip-"));
  process.env.USERS_FILE = join(dizin, "users.json");
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
});
after(async () => {
  if (dizin) await rm(dizin, { recursive: true, force: true });
});

test("eski biçimli kimlikler büyük harfe çevrilir, tekrarlar atılır", () => {
  assert.deepEqual(normalizeWatchlist(["btcusdt", "kripto:BTCUSDT", "bist:thyao", ""]), [
    "kripto:BTCUSDT",
    "bist:THYAO",
  ]);
});

test("açık ekleme zaten listedekini silmez, açık çıkarma olmayanı eklemez", async () => {
  const user = buildUser({ email: `t${Date.now()}@ornek.com`, passwordHash: null });
  user.watchlist = ["kripto:BTCUSDT"];
  await fileStore.insert(user);

  let r = await toggleWatchlist(user.email, "kripto:BTCUSDT", 10, true);
  assert.deepEqual(r?.watchlist, ["kripto:BTCUSDT"], "eski sayfa durumu 'ekle' dese de silinmez");
  assert.equal(r?.added, true);

  r = await toggleWatchlist(user.email, "bist:THYAO", 10, false);
  assert.deepEqual(r?.watchlist, ["kripto:BTCUSDT"], "'çıkar' listede olmayanı eklemez");

  r = await toggleWatchlist(user.email, "bist:THYAO", 10, true);
  assert.deepEqual(r?.watchlist, ["kripto:BTCUSDT", "bist:THYAO"]);

  r = await toggleWatchlist(user.email, "kripto:BTCUSDT", 10, false);
  assert.deepEqual(r?.watchlist, ["bist:THYAO"]);

  // Sınır yalnızca eklemede işler.
  r = await toggleWatchlist(user.email, "abd:AAPL", 1, true);
  assert.equal(r?.limitAsildi, true);
});
