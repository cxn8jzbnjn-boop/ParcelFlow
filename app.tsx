import React, { useState as state, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserMultiFormatReader } from "@zxing/browser";
import {
  Box,
  Boxes,
  LayoutDashboard,
  ScanLine,
  ChartNoAxesCombined,
  Search,
  Plus,
  MapPin,
  ArrowRight,
  Truck,
  PackageCheck,
  TriangleAlert,
  Download,
  X,
  ChevronRight,
  LogOut,
  Camera,
  Menu,
  PackageOpen,
} from "lucide-react";
const labels = ["Received", "Sorted", "In transit", "Delivered"],
  cities = [
    "Sydney",
    "Melbourne",
    "Brisbane",
    "Perth",
    "Adelaide",
    "Gold Coast",
  ];
const lane = (city: string) => "B" + (cities.indexOf(city) + 1);
type Parcel = {
  id: string;
  city: string;
  kg: number;
  stage: number;
  missing: boolean;
  history: [string, number][];
};
const clock = () => Date.now();
const stamp = (n: number) =>
  new Date(n).toLocaleString("en-AU", {
    timeZone: "Australia/Brisbane",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const last = (p: Parcel) => p.history.at(-1)![1];
const alertOf = (p: Parcel) =>
  p.missing
    ? "Missing"
    : p.stage < 3 && clock() - last(p) > 86400000
      ? "Delayed"
      : "";
async function api(path: string, body?: object) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (r.status === 401) return null;
  const data = await r.json();
  if (!r.ok)
    throw Error(
      typeof data.detail === "string" ? data.detail : "Check parcel details",
    );
  return data;
}
function Scanner({ scan }: { scan: (id: string) => void }) {
  const [error, set] = state("");
  useEffect(() => {
    let done = false,
      stop = () => {};
    new BrowserMultiFormatReader()
      .decodeFromVideoDevice(undefined, "camera", (res, err, controls) => {
        if (res && !done) {
          controls.stop();
          scan(res.getText());
        }
      })
      .then((c) => {
        stop = () => c.stop();
        if (done) stop();
      })
      .catch(() => set("Camera unavailable. Enter the tracking ID below."));
    return () => {
      done = true;
      stop();
    };
  }, []);
  return error ? <p>{error}</p> : <video id="camera" muted playsInline />;
}
const nav = ["Overview", "Inventory", "Scan parcel", "Reports"];
function App() {
  const [rows, set] = state<Parcel[]>([]);
  const [role, user] = state("");
  const [page, go] = state(0),
    [q, query] = state(""),
    [filter, select] = state("All"),
    [modal, show] = state(""),
    [err, warn] = state(""),
    [menu, toggle] = state(false),
    [cam, camera] = state(false),
    [limit, more] = state(10),
    [busy, wait] = state(false);
  function open(id = "") {
    warn("");
    show(id);
    camera(false);
  }
  function route(n: number, f = "All") {
    go(n);
    select(f);
    query("");
    more(10);
    toggle(false);
    open();
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        let d = await api("parcels");
        if (!active) return;
        if (!d || d.role !== role) route(0);
        user(d?.role || "");
        set(d?.rows || []);
      } catch {
        warn("Connection lost. Retrying…");
      }
    }
    refresh();
    let t = setInterval(refresh, 5000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [role]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") open();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const sorted = [...rows].sort((a, b) => last(b) - last(a)),
    p = rows.find((x) => x.id === modal);
  const counts = [
    rows.length,
    rows.filter((x) => x.stage === 2).length,
    rows.filter((x) => x.stage === 3).length,
    rows.filter(alertOf).length,
  ];
  const filtered = sorted.filter(
    (x) =>
      (filter === "All" ||
        filter === labels[x.stage] ||
        filter === alertOf(x) ||
        (filter === "Exceptions" && alertOf(x))) &&
      [x.id, x.city, lane(x.city)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  function scan(s: string) {
    const id = s.trim().toUpperCase();
    camera(false);
    if (rows.some((x) => x.id === id)) open(id);
    else warn("No matching parcel for " + id);
  }
  async function save(action: string, data: any = {}) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      let next: Parcel[];
      {
        let result = await api("parcels", {
          action,
          ...(p ? { id: p.id, version: p.history.length } : data),
        });
        if (!result) {
          user("");
          open();
          return;
        }
        next = result.rows;
      }
      set(next);
      open(data.id || modal);
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  function csv() {
    const lines = [
      "Tracking ID,Destination,Lane,Weight kg,Status,Alert,Updated UTC",
      ...filtered.map((x) =>
        [
          x.id,
          x.city,
          lane(x.city),
          x.kg,
          labels[x.stage],
          alertOf(x),
          new Date(last(x)).toISOString(),
        ].join(","),
      ),
    ];
    let a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([lines.join("\r\n")], { type: "text/csv" }),
    );
    a.download = "parcelflow.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const brand = (
    <strong>
      <i>
        <Box />
      </i>
      ParcelFlow
    </strong>
  );
  if (!role)
    return (
      <form
        className="login panel"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            let d = await api(
              "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            if (d) {
              user(d.role);
              warn("");
            } else warn("Incorrect credentials");
          } catch {
            warn("Cannot sign in");
          }
        }}
      >
        {brand}
        <h2>Warehouse sign in</h2>
        <select name="role">
          <option>Operator</option>
          <option>Admin</option>
        </select>
        <input
          required
          type="password"
          name="password"
          placeholder="Password"
        />
        <button>Sign in</button>
        <div className="recruiter">
          <button
            type="button"
            className="white"
            onClick={async () => {
              try {
                const d = await api("recruiter", {});
                if (d?.role !== "Recruiter") throw Error();
                route(0);
                set([]);
                user(d.role);
              } catch {
                warn("Recruiter access unavailable. Please retry.");
              }
            }}
          >
            Explore as recruiter <ArrowRight />
          </button>
          <small>Read-only access to fictional parcels for 30 minutes.</small>
        </div>
        {err}
      </form>
    );
  const admin = role === "Admin";
  const viewer = role === "Recruiter";
  const days = Array.from(
    { length: 7 },
    (_, i) => Math.floor((clock() + 36000000) / 86400000) - 6 + i,
  );
  const stats = days.map((day) =>
    [0, 1].map(
      (j) =>
        rows.filter((x) =>
          x.history.some(
            ([s, t]) =>
              s === labels[j * 3] &&
              Math.floor((t + 36000000) / 86400000) === day,
          ),
        ).length,
    ),
  );
  const max = Math.max(4, Math.ceil(Math.max(...stats.flat()) / 4) * 4);
  const chart = (
    <div className="panel">
      <div className="line">
        <h2>Parcel activity</h2>
        <small>Last 7 days</small>
      </div>
      <div className="legend">
        <b />
        Received
        <b />
        Delivered
      </div>
      <div className="plot">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="grid" style={{ bottom: i * 25 + "%" }}>
            <span>{(max * i) / 4}</span>
          </div>
        ))}
        {stats.map((pair, i) => (
          <div
            key={i}
            className="pair"
            title={pair[0] + " received, " + pair[1] + " delivered"}
          >
            {pair.map((v, k) => (
              <div key={k} style={{ height: (v / max) * 100 + "%" }} />
            ))}
            <small>
              {new Date(days[i] * 86400000).toLocaleDateString("en", {
                weekday: "short",
                timeZone: "UTC",
              })}
            </small>
          </div>
        ))}
      </div>
    </div>
  );
  const table = (list: Parcel[]) => (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Tracking ID",
                "Destination",
                "Lane",
                "Status",
                "Last update",
                "",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} onClick={() => open(x.id)}>
                <td>
                  <button className="link">{x.id}</button>
                </td>
                <td>{x.city}</td>
                <td>{lane(x.city)}</td>
                <td>
                  <em className={"c" + (alertOf(x) ? 4 : x.stage)}>
                    {alertOf(x) || labels[x.stage]}
                  </em>
                </td>
                <td>{stamp(last(x))}</td>
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p>No matching parcels.</p>}
    </>
  );
  return (
    <>
      <aside className={menu ? "active" : ""}>
        {brand}
        <small>WORKSPACE</small>
        {[LayoutDashboard, Boxes, ScanLine, ChartNoAxesCombined].map(
          (Icon, i) => (
            <button
              key={i}
              className={page === i ? "on" : ""}
              onClick={() => route(i)}
            >
              <Icon />
              {nav[i]}
            </button>
          ),
        )}
        <footer>
          <i>{role[0]}</i>
          <div>
            {role}
            <small>{viewer ? "Portfolio access" : "Brisbane team"}</small>
          </div>
          <button
            onClick={async () => {
              await api("logout", {});
              user("");
              set([]);
              route(0);
            }}
          >
            <LogOut aria-label="Sign out" />
          </button>
        </footer>
      </aside>
      <main>
        <header>
          <button className="mobile" onClick={() => toggle(!menu)}>
            <Menu />
          </button>
          <MapPin />
          Brisbane DC <span> / </span> {nav[page]}
          <div />
          <small>
            {viewer ? "Read-only · Sample data" : "Auto-refresh · 5s"}
          </small>
        </header>
        <article>
          <div className="line title">
            <h1>
              {
                [
                  "Warehouse overview",
                  "Parcel inventory",
                  "Scan parcel",
                  "Operations reports",
                ][page]
              }
            </h1>
            {page === 3
              ? admin && (
                  <button onClick={csv}>
                    <Download />
                    Export CSV
                  </button>
                )
              : !viewer && (
                  <button onClick={() => open("new")}>
                    <Plus />
                    New parcel
                  </button>
                )}
          </div>
          {err && !modal && <p role="alert">{err}</p>}
          {(page === 0 || page === 3) && (
            <>
              <section>
                {[Box, Truck, PackageCheck, TriangleAlert].map((Icon, i) => (
                  <button
                    className={"panel metric m" + i}
                    key={i}
                    onClick={() =>
                      route(
                        1,
                        ["All", "In transit", "Delivered", "Exceptions"][i],
                      )
                    }
                  >
                    <i>
                      <Icon />
                    </i>
                    <div>
                      {
                        [
                          "Total parcels",
                          "In transit",
                          "Delivered",
                          "Exceptions",
                        ][i]
                      }
                      <b>{counts[i]}</b>
                    </div>
                  </button>
                ))}
              </section>
              <div className="charts">
                {chart}
                <div className="panel">
                  <h2>{page ? "Destination lanes" : "Status breakdown"}</h2>
                  {(page ? cities : labels).map((name, i) => {
                    const n = rows.filter((x) =>
                      page ? x.city === name : x.stage === i,
                    ).length;
                    return (
                      <div key={i} className="status">
                        <div className="line">
                          {page ? lane(name) + " · " : ""}
                          {name}
                          <b>{n}</b>
                        </div>
                        <div>
                          <div
                            style={{
                              width: (n / (rows.length || 1)) * 100 + "%",
                              background: [
                                "#315dfa",
                                "#8e72e9",
                                "#16a896",
                                "#e89e40",
                              ][i % 4],
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          {page === 2 ? (
            <form
              className="panel scan"
              onSubmit={(e) => {
                e.preventDefault();
                scan(String(new FormData(e.currentTarget).get("id")));
              }}
            >
              <ScanLine size={54} />
              <h2>Find a parcel</h2>
              <p>Scan a label or enter a tracking ID.</p>
              {cam && <Scanner scan={scan} />}
              <input name="id" autoFocus required placeholder="Tracking ID" />
              <button>
                Look up parcel <ArrowRight />
              </button>
              <button
                type="button"
                className="white"
                onClick={() => camera(!cam)}
              >
                <Camera />
                {cam ? "Stop camera" : "Use camera"}
              </button>
            </form>
          ) : (
            <div className="panel data">
              {page === 1 ? (
                <div className="tools">
                  <label>
                    <Search />
                    <input
                      placeholder="Search ID, city or lane"
                      value={q}
                      onChange={(e) => query(e.target.value)}
                    />
                  </label>
                  <select
                    value={filter}
                    onChange={(e) => select(e.target.value)}
                  >
                    {["All", ...labels, "Exceptions", "Missing", "Delayed"].map(
                      (x) => (
                        <option key={x} value={x}>
                          {x === "All" ? "All statuses" : x}
                        </option>
                      ),
                    )}
                  </select>
                  {admin && (
                    <button className="white" onClick={csv}>
                      <Download />
                      CSV
                    </button>
                  )}
                </div>
              ) : (
                <div className="line">
                  <h2>
                    {page
                      ? "Exceptions · missing or inactive over 24h"
                      : "Recent parcels"}
                  </h2>
                  <button
                    className="link"
                    onClick={() => route(1, page ? "Exceptions" : "All")}
                  >
                    View all <ArrowRight />
                  </button>
                </div>
              )}
              {table(
                (page === 3 ? sorted.filter(alertOf) : filtered).slice(
                  0,
                  page === 1 ? limit : 5,
                ),
              )}
              {page === 1 && (
                <div className="line">
                  <small>
                    {Math.min(limit, filtered.length)} of {filtered.length}{" "}
                    parcels
                  </small>
                  {limit < filtered.length && (
                    <button className="link" onClick={() => more(limit + 20)}>
                      Show more
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </article>
      </main>
      {modal && (
        <div className="overlay" onClick={() => open()}>
          <div
            className="panel dialog"
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="line">
              <h2>{p?.id || "New parcel"}</h2>
              <button
                className="link"
                aria-label="Close"
                onClick={() => open()}
              >
                <X />
              </button>
            </div>
            {p ? (
              <>
                <p>
                  {p.city} · Lane {lane(p.city)} · {p.kg} kg
                </p>
                <em className={"c" + p.stage}>{labels[p.stage]}</em>{" "}
                {alertOf(p)}
                <h3>Tracking history · AEST</h3>
                {p.history.map(([s, t], i) => (
                  <div className="event line" key={i}>
                    {s}
                    <small>{stamp(t)}</small>
                  </div>
                ))}
                {!viewer && p.stage < 3 && (
                  <div className="actions">
                    {!p.missing && (
                      <button disabled={busy} onClick={() => save("advance")}>
                        Mark {labels[p.stage + 1].toLowerCase()}
                      </button>
                    )}
                    <button
                      disabled={busy || (p.missing && !admin)}
                      className="white"
                      onClick={() => save("flag")}
                    >
                      {p.missing && !admin
                        ? "Admin required"
                        : p.missing
                          ? "Mark located"
                          : "Report missing"}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  let d = Object.fromEntries(new FormData(e.currentTarget));
                  save("create", {
                    ...d,
                    id: String(d.id).toUpperCase(),
                    kg: Number(d.kg),
                  });
                }}
              >
                Tracking ID
                <input
                  required
                  autoFocus
                  pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{2,29}"
                  name="id"
                  placeholder="Unique tracking ID"
                />
                Destination
                <select name="city">
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                Weight (kg)
                <input
                  required
                  type="number"
                  min=".01"
                  max="1000"
                  step=".01"
                  name="kg"
                />
                <button disabled={busy}>
                  <PackageOpen />
                  Receive parcel
                </button>
              </form>
            )}
            {err && <p role="alert">{err}</p>}
          </div>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
