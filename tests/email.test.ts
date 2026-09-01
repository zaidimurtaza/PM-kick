import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PREFERENCES, EVENT_CATALOG, normalizePreferences, resolveMode,
} from "../src/lib/email/events.ts";
import { lastWeekRange, periodKey } from "../src/lib/email/period.ts";
import { esc, toPlainText, bars, list, shell } from "../src/lib/email/layout.ts";
import { excerptOf, renderEvent, formatDate } from "../src/lib/email/templates.ts";
import { renderSample, SAMPLE_KINDS } from "../src/lib/email/samples.ts";

describe("normalizePreferences", () => {
  test("an absent row yields the catalog defaults", () => {
    assert.deepEqual(normalizePreferences(undefined), DEFAULT_PREFERENCES);
    assert.deepEqual(normalizePreferences(null), DEFAULT_PREFERENCES);
    assert.deepEqual(normalizePreferences({}), DEFAULT_PREFERENCES);
  });

  test("a partial blob keeps stored values and fills the rest", () => {
    const prefs = normalizePreferences({ events: { assigned: "off" }, weeklyDigest: false });
    assert.equal(prefs.events.assigned, "off");
    assert.equal(prefs.events.mentioned, "instant", "untouched events keep their default");
    assert.equal(prefs.weeklyDigest, false);
    assert.equal(prefs.dailyDigest, true);
  });

  test("unknown modes and unknown events cannot corrupt the result", () => {
    const prefs = normalizePreferences({
      events: { assigned: "carrier-pigeon", not_an_event: "instant" },
      dailyDigest: "yes",
    });
    assert.equal(prefs.events.assigned, "instant", "a bad mode falls back to the default");
    assert.equal(prefs.dailyDigest, true, "a non-boolean falls back to the default");
    assert.ok(!("not_an_event" in prefs.events), "unknown keys are dropped");
  });

  test("every catalogued event has a mode after normalising", () => {
    const prefs = normalizePreferences({});
    for (const meta of EVENT_CATALOG) {
      assert.ok(prefs.events[meta.type], `${meta.type} has no mode`);
    }
  });
});

describe("resolveMode", () => {
  test("passes instant and off straight through", () => {
    const prefs = normalizePreferences({ events: { assigned: "instant", linked: "off" } });
    assert.equal(resolveMode(prefs, "assigned"), "instant");
    assert.equal(resolveMode(prefs, "linked"), "off");
  });

  test("deferring to daily with the daily digest off means no email at all", () => {
    const prefs = normalizePreferences({ events: { commented: "daily" }, dailyDigest: false });
    assert.equal(resolveMode(prefs, "commented"), "off",
      "there would be no digest to roll the event into");
  });

  test("daily survives when the digest is on", () => {
    const prefs = normalizePreferences({ events: { commented: "daily" }, dailyDigest: true });
    assert.equal(resolveMode(prefs, "commented"), "daily");
  });
});

describe("lastWeekRange", () => {
  test("from a Monday, covers the seven days before it", () => {
    // 2026-03-09 is a Monday.
    const { start, end } = lastWeekRange(new Date("2026-03-09T08:00:00Z"));
    assert.equal(periodKey(start), "2026-03-02");
    assert.equal(periodKey(end), "2026-03-09", "end is exclusive");
  });

  test("mid-week resolves to the same completed week as that week's Monday", () => {
    const monday = lastWeekRange(new Date("2026-03-09T08:00:00Z"));
    const thursday = lastWeekRange(new Date("2026-03-12T23:30:00Z"));
    assert.equal(periodKey(thursday.start), periodKey(monday.start));
  });

  test("Sunday belongs to the week that started the previous Monday", () => {
    const { start, end } = lastWeekRange(new Date("2026-03-15T12:00:00Z"));
    assert.equal(periodKey(start), "2026-03-02");
    assert.equal(periodKey(end), "2026-03-09");
  });

  test("the range is always exactly seven days", () => {
    for (const day of ["2026-01-01", "2026-02-28", "2026-03-09", "2026-12-31"]) {
      const { start, end } = lastWeekRange(new Date(`${day}T00:00:00Z`));
      assert.equal((end.getTime() - start.getTime()) / 86_400_000, 7, `wrong span for ${day}`);
    }
  });

  test("the period key does not drift with a late-evening UTC clock", () => {
    assert.equal(periodKey(new Date("2026-03-09T23:59:59Z")), "2026-03-09");
  });
});

describe("escaping", () => {
  test("esc neutralises markup", () => {
    assert.equal(esc(`<script>alert("x")</script>`),
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });

  test("a task title containing HTML cannot break out into the email", () => {
    const html = renderEvent("assigned", {
      taskKey: "PM-1",
      taskTitle: `<img src=x onerror="alert(1)">`,
      actorName: "<b>Mallory</b>",
      teamSlug: "core",
      taskId: "abc",
    }).html;
    assert.ok(!html.includes("<img src=x"), "raw tag reached the document");
    assert.ok(!html.includes("<b>Mallory</b>"), "raw actor markup reached the document");
    assert.ok(html.includes("&lt;img src=x"), "the title should appear, escaped");
  });
});

describe("excerptOf", () => {
  test("renders mention markup as a readable @name", () => {
    assert.equal(
      excerptOf("Hey @[Sara Malik](user:3f2504e0-4f89-11d3-9a0c-0305e82c3301) can you look?"),
      "Hey @Sara Malik can you look?",
    );
  });

  test("collapses whitespace and strips markdown noise", () => {
    assert.equal(excerptOf("**bold**\n\n  and   `code`"), "bold and code");
  });

  test("truncates with an ellipsis at the limit", () => {
    const out = excerptOf("x".repeat(400));
    assert.equal(out.length, 240);
    assert.ok(out.endsWith("…"));
  });

  test("leaves a short comment untouched", () => {
    assert.equal(excerptOf("Reproduced on staging."), "Reproduced on staging.");
  });
});

describe("layout primitives", () => {
  /** The widths of the filled portion of each bar, in order. */
  const barWidths = (html: string) =>
    [...html.matchAll(/width="(\d+)%" style="background-color:#C49A3A/g)].map(m => Number(m[1]));

  test("bars scale against the largest value, never dividing by zero", () => {
    assert.equal(bars([]), "", "no rows means no panel");
    assert.deepEqual(barWidths(bars([{ label: "A", value: 0 }, { label: "B", value: 0 }])), [2, 2],
      "an all-zero set must not divide by zero; each bar gets the 2% minimum");
    assert.deepEqual(barWidths(bars([{ label: "A", value: 10 }, { label: "B", value: 5 }])), [100, 50],
      "bars are relative to the largest value");
  });

  test("list renders nothing for an empty set", () => {
    assert.equal(list([]), "");
    assert.ok(list([{ title: "One", href: "#" }]).includes("One"));
  });

  test("toPlainText drops markup and svg but keeps the words", () => {
    const html = shell({
      preheader: "hello",
      eyebrow: "Test",
      title: "A title",
      art: `<svg><rect fill="#fff"/></svg>`,
      blocks: [],
    });
    const text = toPlainText(html);
    assert.ok(text.includes("A title"));
    assert.ok(!text.includes("<"), "no tags survive");
    assert.ok(!text.includes("rect"), "svg internals are dropped");
  });
});

describe("formatDate", () => {
  test("formats a date-only string without timezone drift", () => {
    assert.equal(formatDate("2026-03-09"), "Mon 9 Mar");
  });

  test("returns an empty string for missing or unparseable input", () => {
    assert.equal(formatDate(null), "");
    assert.equal(formatDate(undefined), "");
    assert.equal(formatDate("not-a-date"), "");
  });
});

describe("every template renders", () => {
  for (const kind of SAMPLE_KINDS) {
    test(`${kind} produces a complete message`, () => {
      const message = renderSample(kind, "Dana Reed", "Acme");
      assert.ok(message.subject.length > 0 && message.subject.length < 160, "usable subject line");
      assert.ok(message.html.startsWith("<!DOCTYPE html>"), "a full document");
      assert.ok(message.html.includes("Manage email preferences"), "an unsubscribe route");
      assert.ok(message.text.length > 0, "a text/plain alternative");
      assert.ok(!message.html.includes("undefined"), "no undefined leaked into the body");
      assert.ok(!message.subject.includes("undefined"), "no undefined leaked into the subject");
    });
  }

  test("an unknown kind still renders rather than throwing", () => {
    // Simulates an outbox row written by a newer release.
    const message = renderEvent("something_new" as never, { body: "did a new thing", actorName: "Sara" });
    assert.ok(message.html.includes("did a new thing"));
  });
});
