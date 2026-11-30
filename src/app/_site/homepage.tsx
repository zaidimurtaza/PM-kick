"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Ascii, Dither, TextField } from "./canvases";
import { Showcase } from "./showcase";
import { useUser } from "@/components/user-context";
import { CopyButton, MCP_CLIENTS, useMcpUrl } from "@/components/mcp-connect";
import { bars, eclipse, ecg, globe, heat, orbits, pulseRings, terrain } from "./engine";
import s from "./home.module.css";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/#*+=";

/**
 * Public marketing homepage, monochrome dither style.
 *
 * The app shell locks `html, body` to `overflow: hidden`, so `.root` is the
 * scroll container. Visuals are canvases (see engine.ts) that pause when off
 * screen; this component only wires reveal-on-scroll and the nav state.
 */
export function Homepage() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers: number[] = [];

    // Mono labels decode from random glyphs when they enter view.
    const scramble = (el: HTMLElement) => {
      const final = el.dataset.text ?? "";
      if (still || !final) return;
      let f = 0;
      const id = window.setInterval(() => {
        f++;
        const settled = Math.floor((f / 16) * final.length);
        el.textContent = [...final]
          .map((ch, i) => (i < settled || ch === " " ? ch : GLYPHS[(i * 7 + f * 11) % GLYPHS.length]))
          .join("");
        if (f >= 16) {
          el.textContent = final;
          window.clearInterval(id);
        }
      }, 40);
      timers.push(id);
    };

    const io = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          el.dataset.shown = "";
          el.querySelectorAll<HTMLElement>("[data-scramble]").forEach(scramble);
          io.unobserve(el);
        }
      },
      { root, threshold: 0.15 },
    );
    root.querySelectorAll("[data-reveal]").forEach(el => io.observe(el));

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        root.dataset.scrolled = root.scrollTop > 8 ? "1" : "0";
      });
    };
    root.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      io.disconnect();
      timers.forEach(id => window.clearInterval(id));
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={rootRef} className={s.root} data-scrolled="0">
      <Nav />

      {/* ── Hero: a wall of work, pulsing ────────────────────── */}
      <section className={s.hero}>
        <TextField />
        <div className={s.heroInner}>
          <a href="#mcp" className={s.announce}>
            <span className={s.announceTag}>New</span>
            <span className={s.announceLong}>Using AI? Connect Claude, ChatGPT or Cursor to Pulse</span>
            <span className={s.announceShort}>Using AI? Connect it to Pulse</span>
            <span aria-hidden="true">→</span>
          </a>
          <p className={s.label}>[ Pulse ] Project workspace with an agent built in</p>
          <h1 className={s.heroTitle}>
            <span className={s.line}><span>Ship the plan.</span></span>
            <span className={s.line}><span className={s.dimText}>Skip the busywork.</span></span>
          </h1>
          <p className={s.heroSub}>
            Sprints, backlogs, capacity, budgets and reports in one workspace, run by an agent
            that acts as you and only does what your role allows.
          </p>
          <div className={s.ctas}>
            <Link href="/signup" className={s.btnPrimary}>Start building</Link>
            <Link href="/login" className={s.btnSecondary}>Sign in</Link>
          </div>
        </div>
        <div className={s.heroMeta}>
          <span>Every word here is a piece of work.</span>
          <span>Scroll ↓</span>
        </div>
      </section>

      {/* ── Framed content ───────────────────────────────────── */}
      <div className={s.frame}>
        {/* The real product, live */}
        <section id="product-live" className={s.row}>
          <Corner />
          <div className={`${s.cellPad} ${s.headRow}`} data-reveal>
            <Label n="00" text="The product" />
            <h2 className={s.h2}>This is what you get.<br /><span className={s.dimText}>The real interface, running.</span></h2>
          </div>
          <Showcase />
        </section>

        {/* Agent */}
        <section id="agent" className={`${s.row} ${s.split}`}>
          <Corner />
          <div className={s.cellPad} data-reveal>
            <Label n="01" text="The agent" />
            <h2 className={s.h2}>An agent that works as you.</h2>
            <p className={s.body}>
              Ask a question or hand it a job. It reads and writes real records: plans sprints,
              files tasks, moves work across the board, and builds the chart. Every action runs
              with your permissions, and nothing outside them.
            </p>
            <dl className={s.specs}>
              <div><dt>Context</dt><dd>Link records with / and @</dd></div>
              <div><dt>Inputs</dt><dd>Files, docs, attachments</dd></div>
              <div><dt>Scope</dt><dd>Your role, enforced server-side</dd></div>
              <div><dt>History</dt><dd>Every conversation saved</dd></div>
            </dl>
          </div>
          <div className={s.visualCell}>
            <Ascii shade={globe} className={s.fill} />
            <span className={s.caption}>fig. 01: workspace, rendered in characters</span>
          </div>
        </section>

        {/* Terminal over dithered sea */}
        <section className={`${s.row} ${s.stage}`}>
          <Dither shade={terrain} cell={3} className={s.fill} />
          <div className={s.term} data-reveal>
            <div className={s.termBar}><span>agent</span><span>pm · engineering</span></div>
            <div className={s.termBody}>
              {TERM.map((l, i) => (
                <p key={i} className={s[l.k]} style={{ "--i": i, "--n": l.t.length } as CSSProperties}>
                  <b>{l.p}</b><span>{l.t}</span>
                </p>
              ))}
            </div>
          </div>
        </section>

        {/* MCP: bring your own agent */}
        <section id="mcp" className={`${s.row} ${s.split}`}>
          <Corner />
          <div className={s.cellPad} data-reveal>
            <Label n="02" text="Bring your own AI" />
            <h2 className={s.h2}>Already have an AI?<br /><span className={s.dimText}>Connect it to Pulse.</span></h2>
            <p className={s.body}>
              Pulse is an MCP server. Point Claude, ChatGPT, Cursor or any MCP client at it, sign in
              once, and your AI can plan sprints, file tickets and update work, with exactly the
              access your role has.
            </p>
            <dl className={s.specs}>
              <div><dt>Clients</dt><dd>Claude, ChatGPT, Cursor, VS Code, any MCP client</dd></div>
              <div><dt>Sign-in</dt><dd>OAuth. Approve in the browser, no API keys</dd></div>
              <div><dt>Scope</dt><dd>Your role, checked on every call</dd></div>
              <div><dt>Tools</dt><dd>40+: tasks, sprints, epics, issues, calendar</dd></div>
            </dl>
            <div className={`${s.ctas} ${s.ctasLeft}`}>
              <Link href="/docs/mcp" className={s.btnSecondary}>Setup guide</Link>
            </div>
          </div>
          <div className={`${s.visualCell} ${s.mcpVisual}`}>
            <Dither shade={orbits} cell={3} className={s.fill} />
            <McpPanel />
          </div>
        </section>

        {/* Bento */}
        <section id="product" className={s.row}>
          <div className={`${s.cellPad} ${s.headRow}`} data-reveal>
            <Label n="03" text="The workspace" />
            <h2 className={s.h2}>Everything a project needs.<br /><span className={s.dimText}>Nothing it doesn&apos;t.</span></h2>
          </div>
        </section>
        <section className={`${s.row} ${s.grid3}`}>
          <Feature title="Capacity" text="Resourcing shows who is overloaded before the sprint starts. Hot cells are people over 100%." shade={heat} />
          <Feature title="Reports" text="Portfolio health and sprint progress, charted live from the work itself." shade={bars} />
          <Feature title="Roles" text="Admin, PM, engineer and viewer. Each sees exactly what they should." shade={orbits} />
        </section>
        <section className={`${s.row} ${s.grid2}`}>
          <Feature title="Project health" text="Every project carries a pulse: on track, at risk, or blocked, updated as work moves." shade={ecg} wide />
          <Feature title="One connected graph" text="Sprints, issues, files, calendar and budgets link to each other, not to a spreadsheet." shade={pulseRings} wide />
        </section>

        {/* Steps */}
        <section id="how" className={`${s.row} ${s.grid3} ${s.steps}`}>
          {STEPS.map((st, i) => (
            <div key={st.title} className={s.step} data-reveal style={{ "--i": i } as CSSProperties}>
              <span className={s.stepNum}>{String(i + 1).padStart(2, "0")}</span>
              <h3>{st.title}</h3>
              <p>{st.text}</p>
              <code>{st.code}</code>
            </div>
          ))}
        </section>

        {/* CTA */}
        <section className={`${s.row} ${s.cta}`}>
          <Dither shade={eclipse} cell={3} className={s.fill} />
          <div className={s.ctaInner} data-reveal>
            <Label n="04" text="Get started" />
            <h2 className={s.ctaTitle}>Give your team<br />its pulse back.</h2>
            <div className={s.ctas}>
              <Link href="/signup" className={s.btnPrimary}>Create a workspace</Link>
              <Link href="/login" className={s.btnSecondary}>I have an account</Link>
            </div>
          </div>
        </section>
      </div>

      <footer className={s.footer}>
        <Logo />
        <nav>
          <a href="#agent">Agent</a>
          <a href="#product">Product</a>
          <a href="#how">How it works</a>
          <Link href="/docs/mcp">Connect your AI</Link>
          <Link href="/docs/roles">Roles</Link>
          <Link href="/login">Sign in</Link>
        </nav>
        <small>© {new Date().getFullYear()} Pulse PM</small>
      </footer>
    </div>
  );
}

/* ── Pieces ──────────────────────────────────────────────────────── */

function Nav() {
  // The website is public, but a signed-in visitor gets a way back into the app.
  const { user } = useUser();
  return (
    <header className={s.nav}>
      <Link href="/" aria-label="Pulse home" className={s.navHome}><Logo /></Link>
      <nav className={s.navLinks}>
        <a href="#agent">Agent</a>
        <a href="#mcp">MCP</a>
        <a href="#product">Product</a>
        <a href="#how">How it works</a>
        <Link href="/docs/roles">Roles</Link>
      </nav>
      <div className={s.navRight}>
        {user ? (
          <Link href="/home" className={s.navCta}>Open app</Link>
        ) : (
          <>
            <Link href="/login" className={s.navLink}>Log in</Link>
            <Link href="/signup" className={s.navCta}>Sign up</Link>
          </>
        )}
      </div>
    </header>
  );
}

function Logo() {
  return (
    <span className={s.logo}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M2 13 H7 L9.5 6 L13 19 L15.5 10 L17 13 H22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      </svg>
      Pulse
    </span>
  );
}

function Label({ n, text }: { n: string; text: string }) {
  return (
    <p className={s.label}>
      <span>{n}</span>
      <span data-scramble data-text={text}>{text}</span>
    </p>
  );
}

/** Hairline crosses where the frame's lines meet. */
function Corner() {
  return (
    <>
      <i className={s.cross} data-c="tl" aria-hidden="true" />
      <i className={s.cross} data-c="tr" aria-hidden="true" />
    </>
  );
}

function Feature({ title, text, shade, wide = false }: {
  title: string;
  text: string;
  shade: Parameters<typeof Dither>[0]["shade"];
  wide?: boolean;
}): ReactNode {
  return (
    <article className={s.feature} data-reveal>
      <div className={wide ? s.featureArtWide : s.featureArt}>
        <Dither shade={shade} cell={3} className={s.fill} />
      </div>
      <div className={s.featureText}>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </article>
  );
}

/** Client tabs with the one-line setup for each, pointed at this deployment. */
function McpPanel() {
  const url = useMcpUrl();
  const [active, setActive] = useState(MCP_CLIENTS[0]!.id);
  const client = MCP_CLIENTS.find(c => c.id === active) ?? MCP_CLIENTS[0]!;
  const snippet = client.snippet(url);
  return (
    <div className={s.mcpPanel} data-reveal>
      <div className={s.mcpTabs} role="tablist" aria-label="MCP client">
        {MCP_CLIENTS.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === active}
            className={s.mcpTab}
            onClick={() => setActive(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>
      <pre className={s.mcpCode}><code>{snippet}</code></pre>
      <div className={s.mcpFoot}>
        <span>{client.where}</span>
        <CopyButton text={snippet} className={s.mcpCopy} />
      </div>
    </div>
  );
}

/* ── Content ─────────────────────────────────────────────────────── */

const TERM: { p: string; t: string; k: "tUser" | "tOk" | "tWarn" }[] = [
  { p: "›", t: "plan a 2-week sprint for engineering", k: "tUser" },
  { p: "+", t: "created sprint 15 (2 weeks, starts monday)", k: "tOk" },
  { p: "+", t: "pulled 11 backlog items in priority order", k: "tOk" },
  { p: "!", t: "1 engineer over capacity: 112%", k: "tWarn" },
  { p: "+", t: "charted scope against team velocity", k: "tOk" },
  { p: "=", t: "done. 4 actions, all within role: pm", k: "tOk" },
];

const STEPS = [
  { title: "Create a workspace", text: "Name it, choose a currency, set up teams. About a minute.", code: "workspace.create()" },
  { title: "Invite by role", text: "Admins, PMs, engineers, viewers. Permissions checked on every request.", code: "invite({ role: \"pm\" })" },
  { title: "Hand off the busywork", text: "Ask the agent to plan, file, move and chart. You see every step.", code: "agent.run(\"plan sprint\")" },
];
