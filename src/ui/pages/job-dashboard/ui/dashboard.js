const authPanel = document.getElementById("authentication");
const authForm = document.getElementById("authentication-form");
const tokenField = document.getElementById("token");
const notice = document.getElementById("notice");
let bearer = "";

function showNotice(message, error = false) {
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = message.length === 0;
}

function showAuthentication() {
  bearer = "";
  authPanel.hidden = false;
  showNotice("Enter the bearer token to view job data.", true);
}

function refresh(part) {
  window.htmx.trigger(document.body, "dashboard:" + part);

  if (part === "jobs") {
    const history = document.querySelector(".job-card[open] [data-job-history]");

    if (history) window.htmx.trigger(history, "job:refresh");
  }
}

function refreshDashboard() {
  refresh("jobs");
  refresh("metrics");
}

document.addEventListener("htmx:config:request", (event) => {
  if (bearer) event.detail.ctx.request.headers.Authorization = "Bearer " + bearer;
});

document.addEventListener("htmx:after:request", (event) => {
  const { ctx } = event.detail;

  if (ctx.response.status === 401) {
    if (!bearer || ctx.request.headers.Authorization === "Bearer " + bearer) {
      showAuthentication();
    }

    event.preventDefault();
  } else if (ctx.response.status >= 400) {
    showNotice("Could not load dashboard data (" + ctx.response.status + ").", true);
    event.preventDefault();
  } else if (ctx.response.raw.ok) {
    if (!authPanel.hidden) showNotice("");
    authPanel.hidden = true;
  }
});

document.addEventListener("htmx:error", () => {
  showNotice("Could not reach the dashboard service.", true);
});

document.addEventListener("htmx:before:swap", (event) => {
  for (const { target, fragment } of event.detail.tasks) {
    if (target?.id !== "job-results") continue;
    const expanded = target.querySelector(".job-card[open]");

    if (!expanded) continue;

    for (const card of fragment.querySelectorAll(".job-card")) {
      if (card.dataset.jobId === expanded.dataset.jobId) card.dataset.restoreOpen = "";
    }
  }
});

document.addEventListener("htmx:before:settle", (event) => {
  if (event.target.id !== "job-results") return;
  const card = event.target.querySelector(".job-card[data-restore-open]");

  if (card) {
    delete card.dataset.restoreOpen;
    card.open = true;
  }
});

document.addEventListener(
  "toggle",
  (event) => {
    const card = event.target;

    if (!(card instanceof HTMLDetailsElement) || !card.matches(".job-card[open]")) return;
    const panel = card.querySelector("[data-job-details]");

    if (panel && !panel.querySelector("[data-job-history]")) {
      window.htmx.trigger(panel, "job:open");
    }
  },
  true,
);

authForm.addEventListener("submit", (event) => {
  event.preventDefault();
  bearer = tokenField.value.trim();
  tokenField.value = "";
  refreshDashboard();
});

document.getElementById("refresh").addEventListener("click", refreshDashboard);

window.setInterval(() => {
  if (!document.hidden && authPanel.hidden) refresh("jobs");
}, 5_000);

window.setInterval(() => {
  if (!document.hidden && authPanel.hidden) refresh("metrics");
}, 30_000);

async function retryJob(button) {
  button.disabled = true;

  try {
    const headers = { "Content-Type": "application/json" };

    if (bearer) headers.Authorization = "Bearer " + bearer;

    const response = await fetch("/jobs/" + encodeURIComponent(button.dataset.retry) + "/retry", {
      method: "POST",
      headers,
      body: "{}",
    });

    if (response.status === 401) {
      showAuthentication();

      return;
    }

    const retry = await response.json();

    if (!response.ok) throw new Error(retry.error ?? "Could not retry this job.");

    refreshDashboard();
    showNotice((retry.queued ? "Retry queued: " : "Existing retry: ") + retry.jobId);
  } catch (error) {
    showNotice(error instanceof Error ? error.message : "Could not retry this job.", true);
  } finally {
    button.disabled = false;
  }
}

async function downloadOutput(link) {
  try {
    const response = await fetch(link.href, { headers: { Authorization: "Bearer " + bearer } });

    if (response.status === 401) {
      showAuthentication();

      return;
    }

    if (!response.ok) throw new Error("Could not download this output.");

    const url = URL.createObjectURL(await response.blob());
    const download = document.createElement("a");
    download.href = url;
    download.download = link.download;
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  } catch {
    showNotice("Could not download this output.", true);
  }
}

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const retry = event.target.closest("button[data-retry]");
  const output = event.target.closest("a[data-output]");

  if (retry instanceof HTMLButtonElement) {
    void retryJob(retry);
  } else if (output instanceof HTMLAnchorElement && bearer && output.origin === location.origin) {
    event.preventDefault();
    void downloadOutput(output);
  }
});
