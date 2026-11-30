export const jobDashboardHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>PixelFlow job monitor</title>
    <link rel="stylesheet" href="/ui/components.css">
    <script defer src="/ui/htmx.min.js"></script>
    <style>
      :root {
        color-scheme: light;
        --primary: #00652c;
        --primary-container: #15803d;
        --secondary: #006398;
        --error: #ba1a1a;
        --background: #f8faf9;
        --surface-lowest: #ffffff;
        --surface-low: #f2f4f3;
        --surface-variant: #dae6d7;
        --on-surface: #191c1c;
        --on-surface-variant: #3f493f;
        --outline-variant: #becabc;
        --font-display: Outfit, "Segoe UI", sans-serif;
        --font-body: Geist, "Segoe UI", sans-serif;
        --font-mono: "Geist Mono", ui-monospace, monospace;
        font-family: var(--font-body);
        color: var(--on-surface);
        background: var(--background);
        font-synthesis: none;
        text-rendering: optimizeLegibility;
      }

      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      body { min-width: 320px; margin: 0; background: var(--background); }
      button, input, select { font: inherit; }
      button { cursor: pointer; }
      button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible {
        outline: 3px solid #79db8d;
        outline-offset: 2px;
      }

      .topbar { position: sticky; top: 0; z-index: 2; border-bottom: 1px solid var(--outline-variant); background: var(--surface-lowest); }
      .topbar-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: min(1280px, calc(100% - 48px)); min-height: 64px; margin: 0 auto; }
      .brand, .top-actions, .primary-nav, .toolbar, .filter-chips, .pagination, .job-heading, .job-actions, .retry-links, .output-links { display: flex; align-items: center; }
      .brand { gap: 10px; min-width: 0; }
      .brand-mark { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 6px; color: #fff; background: var(--primary); font-family: var(--font-display); font-size: 15px; font-weight: 700; }
      .brand-name { font-family: var(--font-display); font-size: 18px; font-weight: 600; }
      .primary-nav { gap: 4px; margin-left: 20px; }
      .nav-link { border: 1px solid transparent; border-radius: 6px; padding: 7px 10px; color: var(--on-surface-variant); background: transparent; font-size: 13px; font-weight: 500; text-decoration: none; transition: background 100ms ease-out, color 100ms ease-out; }
      .nav-link:hover { color: var(--on-surface); }
      .nav-link[aria-current="page"] { border-color: var(--outline-variant); color: var(--on-surface); background: var(--surface-low); }
      .top-actions { gap: 12px; }
      .refresh-hint { color: var(--on-surface-variant); font-size: 12px; }

      .button { min-height: 36px; border: 1px solid var(--outline-variant); border-radius: 6px; padding: 7px 12px; color: var(--on-surface); background: var(--surface-lowest); font-size: 13px; font-weight: 500; transition: background 100ms ease-out, border-color 100ms ease-out; }
      .button:hover { border-color: var(--primary); background: var(--surface-low); }
      .button-primary { border-color: var(--primary); color: #fff; background: var(--primary); }
      .button-primary:hover { border-color: var(--primary-container); background: var(--primary-container); }
      .button:disabled { cursor: not-allowed; opacity: 0.45; }

      .page { display: flex; flex-direction: column; gap: 24px; width: min(1280px, calc(100% - 48px)); margin: 0 auto; padding: 32px 0 48px; }
      .job-page { display: flex; flex-direction: column; gap: 24px; }
      .page-heading { display: flex; align-items: end; justify-content: space-between; gap: 16px; }
      .eyebrow { margin: 0 0 4px; color: var(--on-surface-variant); font-size: 11px; font-weight: 500; letter-spacing: 0.2px; text-transform: uppercase; }
      h1, h2, h3, h4, p { margin-top: 0; }
      h1 { margin-bottom: 4px; font-family: var(--font-display); font-size: 24px; font-weight: 600; letter-spacing: -0.25px; line-height: 32px; }
      .subtitle { margin: 0; color: var(--on-surface-variant); font-size: 14px; line-height: 20px; }
      .live-badge, .status-badge, .retry-badge { display: inline-flex; align-items: center; gap: 6px; border-radius: 9999px; padding: 3px 9px; font-size: 11px; font-weight: 500; white-space: nowrap; }
      .live-badge { border: 1px solid var(--outline-variant); color: var(--primary); background: var(--surface-variant); }
      .live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--primary); }

      .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
      .metric-card { display: flex; min-height: 108px; flex-direction: column; justify-content: space-between; gap: 12px; border: 1px solid var(--outline-variant); border-radius: 10px; padding: 16px; background: var(--surface-lowest); box-shadow: 0 1px 3px rgb(25 28 28 / 5%); }
      .metric-label { color: var(--on-surface-variant); font-size: 11px; font-weight: 500; }
      .metric-value { font-family: var(--font-display); font-size: 24px; font-weight: 600; letter-spacing: -0.25px; line-height: 32px; font-variant-numeric: tabular-nums; }
      .metric-value small { color: var(--on-surface-variant); font-family: var(--font-mono); font-size: 12px; font-weight: 400; }

      .toolbar { flex-wrap: wrap; justify-content: space-between; gap: 12px; }
      .filter-chips { flex-wrap: wrap; gap: 6px; }
      .filter-chip { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; border: 1px solid var(--outline-variant); border-radius: 6px; padding: 5px 10px; color: var(--on-surface-variant); background: var(--surface-low); font-size: 13px; font-weight: 500; transition: background 100ms ease-out, border-color 100ms ease-out, color 100ms ease-out; }
      .filter-chip:hover { color: var(--on-surface); }
      .filter-chip[aria-pressed="true"] { border-color: var(--primary); color: var(--on-surface); background: var(--surface-lowest); box-shadow: 0 1px 3px rgb(25 28 28 / 5%); }
      .filter-count { color: var(--on-surface-variant); font-family: var(--font-mono); font-size: 12px; font-variant-numeric: tabular-nums; }
      .pipeline-filter { display: flex; align-items: center; gap: 8px; }
      .pipeline-filter label { color: var(--on-surface-variant); font-size: 13px; }
      select, input { min-height: 36px; min-width: 180px; border: 1px solid var(--outline-variant); border-radius: 6px; padding: 6px 9px; color: var(--on-surface); background: var(--surface-lowest); font-size: 13px; }

      .job-list { display: flex; flex-direction: column; gap: 12px; }
      .job-card { overflow: hidden; border: 1px solid var(--outline-variant); border-radius: 10px; background: var(--surface-lowest); box-shadow: 0 1px 3px rgb(25 28 28 / 5%); }
      .job-summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 76px; padding: 14px 16px; }
      .job-heading { min-width: 0; gap: 12px; }
      .file-mark { display: grid; width: 40px; height: 40px; flex: 0 0 auto; place-items: center; border: 1px solid var(--outline-variant); border-radius: 6px; color: var(--secondary); background: var(--surface-low); font-family: var(--font-mono); font-size: 11px; font-weight: 500; }
      .job-name { display: block; max-width: 100%; overflow: hidden; border: 0; padding: 0; color: var(--on-surface); background: transparent; font-size: 15px; font-weight: 600; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
      .job-name:hover { color: var(--primary); }
      .job-id { overflow-wrap: anywhere; color: var(--on-surface-variant); font-family: var(--font-mono); font-size: 12px; }
      .job-meta { margin: 3px 0 0; color: var(--on-surface-variant); font-size: 13px; }
      .job-actions { flex: 0 0 auto; justify-content: end; gap: 12px; }
      .job-time { color: var(--on-surface-variant); font-family: var(--font-mono); font-size: 12px; font-variant-numeric: tabular-nums; }
      .status-badge { border: 1px solid var(--outline-variant); color: var(--on-surface-variant); background: var(--surface-low); }
      .status-badge::before { width: 6px; height: 6px; border-radius: 50%; background: var(--outline-variant); content: ""; }
      .status-completed, .status-published { border-color: var(--outline-variant); color: var(--primary); background: var(--surface-variant); }
      .status-completed::before, .status-published::before { background: var(--primary); }
      .status-running, .status-retry { color: var(--secondary); background: #e8f4fb; }
      .status-running::before, .status-retry::before { background: var(--secondary); }
      .status-failed, .status-failing { border-color: #efc3c0; color: var(--error); background: #fff0ee; }
      .status-failed::before, .status-failing::before { background: var(--error); }
      .status-cancelled { color: #97344a; background: #fff1f1; }
      .retry-links { flex-wrap: wrap; gap: 4px 8px; }
      .retry-link { border: 0; padding: 0; color: var(--primary); background: transparent; font-family: var(--font-mono); font-size: 11px; }
      .retry-link:hover { text-decoration: underline; }
      .job-inspector { border-top: 1px solid var(--outline-variant); padding: 16px; background: var(--surface-low); }
      .inspector-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
      .inspector-heading h3 { margin: 0; font-family: var(--font-display); font-size: 18px; font-weight: 600; }
      .inspector-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .inspector-panel { min-width: 0; border: 1px solid var(--outline-variant); border-radius: 10px; padding: 12px; background: var(--surface-lowest); }
      .inspector-panel h4 { margin: 0 0 8px; color: var(--on-surface-variant); font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
      .history-list { display: flex; flex-direction: column; gap: 6px; }
      .history-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; border-top: 1px solid var(--surface-container); padding-top: 7px; }
      .history-row:first-child { border-top: 0; padding-top: 0; }
      .history-main { min-width: 0; }
      .history-title { overflow-wrap: anywhere; color: var(--on-surface); font-size: 13px; font-weight: 500; }
      .history-meta { margin-top: 2px; color: var(--on-surface-variant); font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; }
      .output-links { flex-wrap: wrap; gap: 8px; }
      .output-link { color: var(--primary); font-size: 13px; text-underline-offset: 2px; }
      .empty { border: 1px dashed var(--outline-variant); border-radius: 10px; padding: 28px 16px; color: var(--on-surface-variant); text-align: center; }
      .pagination { display: flex; align-items: center; justify-content: center; gap: 12px; }
      .page-label { min-width: 72px; color: var(--on-surface-variant); font-size: 12px; text-align: center; }
      .notice { min-height: 20px; margin: 0; color: var(--on-surface-variant); font-size: 13px; }
      .notice.error { color: var(--error); }
      .auth-panel { max-width: 520px; margin: 32px auto; border: 1px solid var(--outline-variant); border-radius: 10px; padding: 20px; background: var(--surface-lowest); box-shadow: 0 1px 3px rgb(25 28 28 / 5%); }
      .auth-panel h2 { margin: 0 0 12px; font-family: var(--font-display); font-size: 18px; }
      .auth-form { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; }
      .auth-form label { display: grid; flex: 1 1 220px; gap: 5px; color: var(--on-surface-variant); font-size: 12px; }
      .auth-note { margin: 10px 0 0; color: var(--on-surface-variant); font-size: 12px; }
      .muted { color: var(--on-surface-variant); font-size: 12px; }

      @media (max-width: 760px) {
        .topbar-inner, .page { width: calc(100% - 32px); }
        .topbar-inner { flex-wrap: wrap; padding: 10px 0; }
        .primary-nav { margin-left: auto; }
        .top-actions { width: 100%; justify-content: space-between; }
        .page { padding-top: 24px; }
        .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .job-summary { align-items: flex-start; flex-direction: column; }
        .job-actions { width: 100%; justify-content: space-between; }
      }

      @media (max-width: 520px) {
        .page-heading { align-items: flex-start; flex-direction: column; }
        .metrics { gap: 8px; }
        .metric-card { min-height: 96px; padding: 12px; }
        .toolbar { align-items: stretch; flex-direction: column; }
        .filter-chips { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .filter-chip { justify-content: space-between; }
        .pipeline-filter { align-items: stretch; flex-direction: column; }
        .pipeline-filter select { width: 100%; }
        .inspector-grid { grid-template-columns: 1fr; }
      }

      @media (prefers-color-scheme: dark) {
        :root {
          color-scheme: dark;
          --primary: #79db8d;
          --primary-container: #15803d;
          --secondary: #93ccff;
          --error: #ffb4ab;
          --background: #111414;
          --surface-lowest: #0b0f0f;
          --surface-low: #191c1c;
          --surface-variant: #3f493f;
          --on-surface: #e1e3e2;
          --on-surface-variant: #becabc;
          --outline-variant: #3f493f;
        }

        .status-running, .status-retry { background: #003351; }
        .status-failed, .status-failing { border-color: #93000a; background: #93000a; }
        .status-cancelled { color: #ffb2bd; background: #630a25; }
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">PF</span>
          <span class="brand-name">PixelFlow</span>
          <nav class="primary-nav" aria-label="Primary navigation">
            <a class="nav-link job-navigation" href="#overview">Overview</a>
            <a class="nav-link job-navigation" href="#jobs" aria-current="page">Jobs</a>
            <button class="nav-link" type="button" id="service-view" hx-get="/ui/service" hx-target="#management-content" hx-swap="innerHTML" hx-sync="#management-content:replace">Service</button>
            <button class="nav-link" type="button" id="storage-view" hx-get="/ui/storage" hx-target="#management-content" hx-swap="innerHTML" hx-sync="#management-content:replace">Storage</button>
          </nav>
        </div>
        <div class="top-actions">
          <span class="refresh-hint">Auto-refresh every 5 s</span>
          <button class="button" id="refresh" type="button" aria-label="Refresh job data">Refresh</button>
        </div>
      </div>
    </header>

    <main class="page" id="overview">
      <div class="job-page" id="job-page">
      <section class="page-heading" aria-labelledby="page-title">
        <div>
          <p class="eyebrow">Operations</p>
          <h1 id="page-title">Image pipeline monitor</h1>
          <p class="subtitle">Follow persisted job states, attempts and pipeline node history.</p>
        </div>
        <span class="live-badge" role="status"><span class="live-dot" aria-hidden="true"></span>Auto-refresh active</span>
      </section>

      <section class="metrics" aria-label="Job metrics">
        <article class="metric-card">
          <span class="metric-label">Jobs tracked</span>
          <span class="metric-value" id="metric-total">—</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">Active jobs</span>
          <span class="metric-value" id="metric-active">—</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">Success rate</span>
          <span class="metric-value" id="metric-success">—</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">Median render time</span>
          <span class="metric-value" id="metric-duration">—</span>
        </article>
      </section>

      <section class="toolbar" aria-label="Job filters">
        <div class="filter-chips" id="status-filters" role="group" aria-label="Filter by status"></div>
        <form class="pipeline-filter" id="filters">
          <label for="pipeline-filter">Pipeline</label>
          <select id="pipeline-filter">
            <option value="">All pipelines</option>
          </select>
          <button class="button" type="submit">Apply</button>
        </form>
      </section>

      <section id="jobs" class="job-list" aria-label="Job runs">
        <p class="empty">Loading jobs…</p>
      </section>

      <nav class="pagination" aria-label="Job pages">
        <button class="button" id="previous" type="button" disabled>Previous</button>
        <span class="page-label" id="page-label">Page 1</span>
        <button class="button" id="next" type="button" disabled>Next</button>
      </nav>
      </div>

      <section class="auth-panel" id="authentication" hidden>
        <h2>Authentication required</h2>
        <form class="auth-form" id="authentication-form">
          <label>
            Bearer token
            <input id="token" type="password" autocomplete="current-password" required>
          </label>
          <button class="button button-primary" type="submit">Connect</button>
        </form>
        <p class="auth-note">The token stays in memory and is not added to URLs or browser storage.</p>
      </section>
      <p class="notice" id="notice" role="status"></p>
      <section id="management-content" aria-live="polite"></section>
    </main>

    <script>
      const pageSize = 50;
      const filterForm = document.getElementById("filters");
      const statusFilters = document.getElementById("status-filters");
      const pipelineFilter = document.getElementById("pipeline-filter");
      const jobsContainer = document.getElementById("jobs");
      const pageLabel = document.getElementById("page-label");
      const previousButton = document.getElementById("previous");
      const nextButton = document.getElementById("next");
      const authenticationPanel = document.getElementById("authentication");
      const authenticationForm = document.getElementById("authentication-form");
      const tokenInput = document.getElementById("token");
      const notice = document.getElementById("notice");
      const jobPage = document.getElementById("job-page");
      const managementContent = document.getElementById("management-content");
      let offset = 0;
      let selectedStatus = "";
      let bearerToken = "";
      let authenticationRequired = false;
      let managementPath = "";
      let hasMore = false;
      let selectedJobId = "";
      let panels = new Map();

      function setNotice(message, isError) {
        notice.textContent = message;
        notice.className = isError ? "notice error" : "notice";
      }

      function selectNavigation(current) {
        document.querySelectorAll(".primary-nav .nav-link").forEach(function (link) {
          if (link === current) link.setAttribute("aria-current", "page");
          else link.removeAttribute("aria-current");
        });
      }

      document.querySelectorAll(".job-navigation").forEach(function (link) {
        link.addEventListener("click", function () {
          managementPath = "";
          managementContent.innerHTML = "";
          jobPage.hidden = false;
          selectNavigation(link);
        });
      });
      [["service-view", "/ui/service"], ["storage-view", "/ui/storage"]].forEach(function (entry) {
        const button = document.getElementById(entry[0]);
        button.addEventListener("click", function () {
          managementPath = entry[1];
          managementContent.innerHTML = "";
          jobPage.hidden = true;
          selectNavigation(button);
        });
      });
      document.body.addEventListener("htmx:config:request", function (event) {
        const path = event.detail.ctx.request.action;
        if (bearerToken && (path === "/ui/service" || path === "/ui/storage" || path === "/ui/storage/probe")) {
          event.detail.ctx.request.headers.Authorization = "Bearer " + bearerToken;
        }
      });
      document.body.addEventListener("htmx:before:response", function (event) {
        const path = event.detail.ctx.request.action;
        if (!managementPath || (path === "/ui/service" && managementPath !== path) ||
            ((path === "/ui/storage" || path === "/ui/storage/probe") && managementPath !== "/ui/storage")) {
          event.preventDefault();
          return;
        }
        const status = event.detail.ctx.response.status;
        if (status >= 400) {
          event.preventDefault();
          if (status === 401) {
            authenticationRequired = true;
            authenticationPanel.hidden = false;
            setNotice("Enter the bearer token to view service settings.", true);
          } else {
            setNotice("The service view could not be loaded.", true);
          }
        } else {
          setNotice("", false);
        }
      });
      document.body.addEventListener("htmx:error", function () {
        setNotice("The service view could not be loaded.", true);
      });

      async function requestJson(path, options) {
        const headers = options && options.headers ? Object.assign({}, options.headers) : {};
        if (bearerToken) headers.Authorization = "Bearer " + bearerToken;

        const response = await fetch(path, Object.assign({}, options || {}, {
          headers: headers,
          cache: "no-store"
        }));

        if (response.status === 401) {
          authenticationRequired = true;
          authenticationPanel.hidden = false;
          throw new Error("Enter the bearer token to view job data.");
        }

        const value = await response.json();

        if (!response.ok) throw new Error(value.error || "The request could not be completed.");

        authenticationRequired = false;
        authenticationPanel.hidden = true;
        return value;
      }

      function addText(parent, tag, className, value) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        element.textContent = value === null || value === undefined ? "—" : String(value);
        parent.appendChild(element);
        return element;
      }

      function addJobLink(parent, id, label) {
        const button = document.createElement("button");
        button.className = "retry-link";
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", function () { void toggleDetails(id); });
        parent.appendChild(button);
      }

      function formatDate(value) {
        return new Intl.DateTimeFormat("en", {
          dateStyle: "medium",
          timeStyle: "short"
        }).format(new Date(value));
      }

      function formatDuration(value) {
        return value === null ? "—" : new Intl.NumberFormat("en").format(value) + "\u00a0ms";
      }

      function makeHistoryList(items, renderItem, emptyMessage) {
        const list = document.createElement("div");
        list.className = "history-list";

        if (items.length === 0) {
          addText(list, "p", "muted", emptyMessage);
          return list;
        }

        for (const item of items) {
          const row = document.createElement("div");
          row.className = "history-row";
          renderItem(row, item);
          list.appendChild(row);
        }

        return list;
      }

      async function queueRetry(id, button) {
        button.disabled = true;

        try {
          const retry = await requestJson("/jobs/" + encodeURIComponent(id) + "/retry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}"
          });
          selectedJobId = retry.jobId;
          selectedStatus = "";
          offset = 0;
          await Promise.all([loadJobs(), loadMetrics()]);
          setNotice(
            (retry.queued ? "Retry queued: " : "Existing retry: ") + retry.jobId,
            false,
          );
        } catch (error) {
          button.disabled = false;
          setNotice(error instanceof Error ? error.message : "Could not retry this job.", true);
        }
      }

      function renderDetails(panel, job) {
        panel.replaceChildren();

        const heading = document.createElement("div");
        heading.className = "inspector-heading";
        addText(heading, "h3", "", "Persisted execution history");
        const close = document.createElement("button");
        close.className = "button";
        close.type = "button";
        close.textContent = "Close";
        close.addEventListener("click", function () {
          selectedJobId = "";
          panel.hidden = true;
        });
        heading.appendChild(close);
        panel.appendChild(heading);

        const summary = document.createElement("p");
        summary.className = "muted";
        summary.textContent =
          (job.pipelineId || "Unconfigured pipeline") + " · " +
          job.status + " · " + job.attempts + " attempts · updated " +
          formatDate(job.updatedAt);
        panel.appendChild(summary);

        const retryLinks = document.createElement("div");
        retryLinks.className = "retry-links";

        if (job.retryOf) {
          addText(retryLinks, "span", "retry-badge", "Retry of");
          addJobLink(retryLinks, job.retryOf, job.retryOf);
        }
        if (job.retryJobId) {
          addText(retryLinks, "span", "retry-badge", "Retried as");
          addJobLink(retryLinks, job.retryJobId, job.retryJobId);
        }

        if (retryLinks.childElementCount > 0) panel.appendChild(retryLinks);

        const grid = document.createElement("div");
        grid.className = "inspector-grid";
        const attempts = document.createElement("section");
        attempts.className = "inspector-panel";
        addText(attempts, "h4", "", "Attempts");
        attempts.appendChild(makeHistoryList(
          job.attemptHistory,
          function (row, attempt) {
            const main = document.createElement("div");
            main.className = "history-main";
            addText(main, "div", "history-title", "Attempt " + attempt.number);
            addText(main, "div", "history-meta", formatDate(attempt.startedAt));
            const result = attempt.outcome || "running";
            addText(row, "span", "status-badge status-" + result, result);
            row.appendChild(main);
          },
          "No render attempts yet."
        ));

        const nodes = document.createElement("section");
        nodes.className = "inspector-panel";
        addText(nodes, "h4", "", "Pipeline node history");
        nodes.appendChild(makeHistoryList(
          job.nodeHistory,
          function (row, node) {
            const main = document.createElement("div");
            main.className = "history-main";
            addText(main, "div", "history-title", (node.stepIndex + 1) + ". " + node.operation);
            addText(main, "div", "history-meta", node.nodeId + (node.variant ? " · " + node.variant : ""));
            const duration = formatDuration(node.durationMs);
            addText(row, "span", "status-badge status-" + node.state, node.state + " · " + duration);
            row.appendChild(main);
          },
          "No node events persisted for this job."
        ));
        grid.append(attempts, nodes);
        panel.appendChild(grid);

        const outputPanel = document.createElement("section");
        outputPanel.className = "inspector-panel";
        outputPanel.style.marginTop = "12px";
        addText(outputPanel, "h4", "", "Published outputs");

        if (job.outputs.length === 0) {
          addText(outputPanel, "p", "muted", "No published outputs.");
        } else {
          const links = document.createElement("div");
          links.className = "output-links";
          for (const output of job.outputs) {
            const link = document.createElement("a");
            link.className = "output-link";
            link.href = output.url;
            link.textContent = output.name;
            links.appendChild(link);
          }
          outputPanel.appendChild(links);
        }

        panel.appendChild(outputPanel);
      }

      async function loadDetails(id) {
        const panel = panels.get(id);
        if (!panel) return;

        try {
          const job = await requestJson("/jobs/" + encodeURIComponent(id) + "/details");
          if (selectedJobId !== id) return;
          renderDetails(panel, job);
          panel.hidden = false;
          setNotice("", false);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "Could not load job details.", true);
        }
      }

      async function toggleDetails(id) {
        if (selectedJobId === id) {
          selectedJobId = "";
          const current = panels.get(id);
          if (current) current.hidden = true;
          return;
        }

        selectedJobId = id;
        for (const [jobId, panel] of panels) panel.hidden = jobId !== id;
        await loadDetails(id);
      }

      function renderJobCard(job) {
        const card = document.createElement("article");
        card.className = "job-card";
        card.dataset.jobId = job.jobId;

        const summary = document.createElement("div");
        summary.className = "job-summary";
        const heading = document.createElement("div");
        heading.className = "job-heading";
        const mark = addText(heading, "span", "file-mark", "IMG");
        mark.setAttribute("aria-hidden", "true");
        const labels = document.createElement("div");
        labels.style.minWidth = "0";
        const title = document.createElement("button");
        title.className = "job-name";
        title.type = "button";
        title.textContent = job.name;
        title.setAttribute("aria-expanded", String(selectedJobId === job.jobId));
        title.addEventListener("click", function () { void toggleDetails(job.jobId); });
        labels.appendChild(title);
        addText(labels, "span", "job-id", job.jobId);
        addText(
          labels,
          "p",
          "job-meta",
          (job.pipelineId || "Unconfigured pipeline") + " · " + job.attempts +
            " attempts · " + formatDate(job.updatedAt),
        );
        heading.appendChild(labels);

        const actions = document.createElement("div");
        actions.className = "job-actions";
        if (job.retryAt !== null) {
          addText(actions, "span", "job-time", "Retry at " + formatDate(job.retryAt));
        }
        const status = addText(actions, "span", "status-badge status-" + job.status, job.status);
        status.setAttribute("role", "status");

        if (job.status === "failed") {
          const retryButton = document.createElement("button");
          retryButton.className = "button";
          retryButton.type = "button";
          retryButton.textContent = "Retry job";
          retryButton.addEventListener("click", function () {
            void queueRetry(job.jobId, retryButton);
          });
          actions.appendChild(retryButton);
        }

        if (job.retryOf) {
          const retry = document.createElement("div");
          retry.className = "retry-links";
          addJobLink(retry, job.retryOf, "Retry of");
          actions.appendChild(retry);
        }

        summary.append(heading, actions);
        card.appendChild(summary);
        const inspector = document.createElement("section");
        inspector.className = "job-inspector";
        inspector.setAttribute("aria-label", "Execution history for " + job.name);
        inspector.hidden = selectedJobId !== job.jobId;
        card.appendChild(inspector);
        panels.set(job.jobId, inspector);

        return card;
      }

      function renderJobs(page) {
        fillPipelineFilter(page.pipelineIds);
        hasMore = page.hasMore;
        panels = new Map();
        jobsContainer.replaceChildren();

        if (page.jobs.length === 0) {
          addText(jobsContainer, "p", "empty", "No jobs match these filters.");
          selectedJobId = "";
        } else {
          for (const job of page.jobs) jobsContainer.appendChild(renderJobCard(job));
        }

        const start = page.jobs.length === 0 ? 0 : page.offset + 1;
        const end = page.offset + page.jobs.length;
        pageLabel.textContent = page.jobs.length === 0
          ? "No jobs"
          : start + "–" + end + (hasMore ? " jobs · more available" : " jobs");
        previousButton.disabled = page.offset === 0;
        nextButton.disabled = !hasMore;

        if (selectedJobId && panels.has(selectedJobId)) void loadDetails(selectedJobId);
      }

      async function loadJobs() {
        const query = new URLSearchParams();
        query.set("limit", String(pageSize));
        query.set("offset", String(offset));
        if (selectedStatus) query.set("status", selectedStatus);
        if (pipelineFilter.value) query.set("pipeline", pipelineFilter.value);

        try {
          renderJobs(await requestJson("/jobs?" + query.toString()));
          setNotice("", false);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "Could not load jobs.", true);
        }
      }

      async function loadMetrics() {
        try {
          const metrics = await requestJson("/jobs/metrics");
          renderMetrics(metrics);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "Could not load metrics.", true);
        }
      }

      function renderMetrics(metrics) {
        document.getElementById("metric-total").textContent =
          new Intl.NumberFormat("en").format(metrics.totalJobs);
        document.getElementById("metric-active").textContent =
          new Intl.NumberFormat("en").format(metrics.activeJobs);
        document.getElementById("metric-success").textContent =
          metrics.successRatePercent === null ? "—" : metrics.successRatePercent + "\u00a0%";
        document.getElementById("metric-duration").textContent =
          metrics.p50RenderMs === null ? "—" : new Intl.NumberFormat("en").format(metrics.p50RenderMs) + "\u00a0ms";
        renderStatusFilters(metrics.byStatus, metrics.totalJobs);
      }

      function renderStatusFilters(counts, total) {
        const options = [
          { value: "", label: "All", count: total },
          { value: "claiming", label: "Claiming", count: counts.claiming },
          { value: "pending", label: "Pending", count: counts.pending },
          { value: "running", label: "Running", count: counts.running },
          { value: "retry", label: "Retry", count: counts.retry },
          { value: "published", label: "Published", count: counts.published },
          { value: "failing", label: "Failing", count: counts.failing },
          { value: "completed", label: "Completed", count: counts.completed },
          { value: "failed", label: "Failed", count: counts.failed },
          { value: "cancelled", label: "Cancelled", count: counts.cancelled }
        ];
        statusFilters.replaceChildren();

        for (const option of options) {
          const button = document.createElement("button");
          button.className = "filter-chip";
          button.type = "button";
          button.setAttribute("aria-pressed", String(selectedStatus === option.value));
          addText(button, "span", "", option.label);
          addText(button, "span", "filter-count", option.count);
          button.addEventListener("click", function () {
            selectedStatus = option.value;
            offset = 0;
            renderStatusFilters(counts, total);
            void loadJobs();
          });
          statusFilters.appendChild(button);
        }
      }

      function fillPipelineFilter(pipelineIds) {
        const selected = pipelineFilter.value;
        const options = [document.createElement("option")];
        options[0].value = "";
        options[0].textContent = "All pipelines";

        for (const id of pipelineIds) {
          const option = document.createElement("option");
          option.value = id;
          option.textContent = id;
          options.push(option);
        }

        pipelineFilter.replaceChildren(...options);
        if (pipelineIds.includes(selected)) pipelineFilter.value = selected;
      }

      filterForm.addEventListener("submit", function (event) {
        event.preventDefault();
        offset = 0;
        void loadJobs();
      });

      document.getElementById("refresh").addEventListener("click", function () {
        void loadJobs();
        void loadMetrics();
      });

      previousButton.addEventListener("click", function () {
        offset = Math.max(0, offset - pageSize);
        void loadJobs();
      });

      nextButton.addEventListener("click", function () {
        if (!hasMore) return;
        offset += pageSize;
        void loadJobs();
      });

      authenticationForm.addEventListener("submit", function (event) {
        event.preventDefault();
        bearerToken = tokenInput.value.trim();
        void loadJobs();
        void loadMetrics();
        if (managementPath) {
          void htmx.ajax("GET", managementPath, { target: "#management-content", swap: "innerHTML" });
        }
      });

      void loadJobs();
      void loadMetrics();
      window.setInterval(function () {
        if (document.hidden || (authenticationRequired && !bearerToken)) return;
        void loadJobs();
      }, 5000);
      window.setInterval(function () {
        if (document.hidden || (authenticationRequired && !bearerToken)) return;
        void loadMetrics();
      }, 30_000);
    </script>
  </body>
</html>`;
