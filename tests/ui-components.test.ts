import { describe, expect, test } from "vitest";
import { badge, button, card, imagePreview, tabs, text } from "../src/ui/shared/ui/index.ts";
import { jobRow, kanbanCard } from "../src/ui/entities/job/index.ts";
import { dashboard } from "../src/ui/dashboard.ts";

describe("UI components", () => {
  test("escapes management data and distinguishes configured and loaded models", () => {
    const html = dashboard.service({
      models: [{ name: "<BEN2>", loaded: false }, { name: "UltraFace", loaded: true }],
      concurrency: 2,
      queued: 3,
      running: 1,
      inferenceConcurrency: 1,
      maxRetries: 4,
      modelCache: "<unsafe>",
      maskCache: { path: "cache", maxBytes: 123, maxAgeSeconds: 456 },
    });

    expect(html).toContain("&lt;BEN2&gt;");
    expect(html).not.toContain("<BEN2>");
    expect(html).toContain("Configured, not currently loaded");
    expect(html).toContain("Loaded");
    expect(html).toContain("3 waiting, 1 running");
    expect(html).toContain("&lt;unsafe&gt;");
    expect(html).toContain("123 bytes");
    expect(html).toContain("456 seconds");
    const storage = dashboard.storage({
      routes: [{ pipeline: "<script>", input: "<input>", output: "<output>", inputStatus: "present", outputStatus: "missing", s3InputPrefix: "" }],
      source: {
        bucket: "input-bucket",
        region: "us-east-1",
        endpoint: null,
        prefixes: [""],
        result: { status: "failed", bytes: null },
      },
      destination: null,
    });
    expect(storage).not.toContain("<script>");
    expect(storage).toContain("&lt;script&gt;");
    expect(storage).toContain("&lt;input&gt;");
    expect(storage).toContain("(bucket root)");
    expect(storage).toContain("Directory unavailable");
    expect(storage).toContain("s3://input-bucket");
    expect(storage).toContain("Check failed; see service logs");
    expect(storage).toContain("Volume: Not available");
  });

  test("escapes untrusted labels and composes status badges inside cards", () => {
    const markup = card({
      title: '<script>alert("title")</script>',
      content: [text("<unsafe>"), badge("error", 'Failed & "retry"')],
    });

    expect(markup).toContain("&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;");
    expect(markup).toContain("&lt;unsafe&gt;");
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Failed &amp; &quot;retry&quot;");
    expect(markup).not.toContain("<script>");
  });

  test("renders an accessible icon button with an explicit HTMX request", () => {
    const markup = button({
      variant: "icon",
      icon: "refresh",
      label: "Refresh",
      request: { method: "get", path: "/jobs?status=running&limit=5", target: "jobs", swap: "innerHTML" },
    });

    expect(markup).toContain('aria-label="Refresh"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('hx-get="/jobs?status=running&amp;limit=5"');
    expect(markup).toContain('hx-target="#jobs"');
    expect(markup).toContain('hx-swap="innerHTML"');
  });

  test("rejects cross-origin paths and unsafe HTMX selectors", () => {
    expect(() =>
      button({
        variant: "primary",
        label: "Run",
        request: { method: "post", path: "//example.com/run", target: "jobs", swap: "outerHTML" },
      }),
    ).toThrow("same-origin");
    expect(() =>
      button({
        variant: "primary",
        label: "Run",
        request: { method: "get", path: "/jobs", target: 'jobs" hx-post="/run', swap: "innerHTML" },
      }),
    ).toThrow("element IDs");
    expect(() =>
      tabs({ label: "Jobs", items: [{ label: "All", href: "/\\example.com", current: true }] }),
    ).toThrow("same-origin");
  });

  test("escapes HTMX attributes once and preserves disabled POST actions", () => {
    const markup = button({
      variant: "secondary",
      label: '<Run "job">',
      disabled: true,
      request: { method: "post", path: '/jobs?name="a"&next=<b>', target: "jobs", swap: "outerHTML" },
    });

    expect(markup).toContain('hx-post="/jobs?name=&quot;a&quot;&amp;next=&lt;b&gt;"');
    expect(markup).toContain("disabled");
    expect(markup).toContain("&lt;Run &quot;job&quot;&gt;");
    expect(markup).not.toContain("&amp;quot;");
    expect(markup).not.toContain("<b>");
  });

  test("preserves ordinary navigation and marks exactly one current link", () => {
    const markup = tabs({
      label: "Jobs",
      target: "job-list",
      items: [
        { label: "All", href: "/jobs", current: true },
        { label: "Failed", href: "/jobs?status=failed", current: false },
      ],
    });

    expect(markup).toMatch(/href="\/jobs"\s+aria-current="page"\s+hx-get="\/jobs"/);
    expect(markup).toContain('href="/jobs?status=failed"');
    expect(markup).toContain('hx-target="#job-list"');
    expect(() => tabs({ label: "Jobs", items: [] })).toThrow("exactly one");
  });

  test("renders job and Kanban states with accessible bounded progress", () => {
    const row = jobRow({
      name: "<image>",
      id: "#1",
      details: "Processing",
      state: "running",
      stateLabel: "Running",
      progress: 60,
      actions: [button({ variant: "secondary", label: "Inspect" })],
    });
    const cardMarkup = kanbanCard({
      name: "photo.jpg",
      pipeline: "web",
      details: "Timeout",
      state: "error",
      stateLabel: "Failed",
      imagePath: "/images/photo.jpg",
    });

    expect(row).toContain("&lt;image&gt;");
    expect(row).toContain('max="100" value="60" aria-label="Progress"');
    expect(row).toContain("<button");
    expect(row).toContain("Inspect");
    expect(cardMarkup).toContain('src="/images/photo.jpg" alt="photo.jpg"');
    expect(cardMarkup).toContain("Failed");

    const queued = jobRow({
      name: "photo.jpg",
      id: "#2",
      details: "Starting",
      state: "running",
      stateLabel: "Running",
      progress: 0,
    });

    expect(queued).toContain('value="0"');
    expect(() =>
      kanbanCard({
        name: "photo.jpg",
        pipeline: "web",
        details: "Processing",
        state: "running",
        stateLabel: "Running",
        progress: Number.NaN,
      }),
    ).toThrow("between 0 and 100");
  });

  test("renders before and after images without accepting external URLs", () => {
    const preview = imagePreview({
      state: "after",
      title: "After",
      details: "800 × 800",
      imagePath: "/images/result.webp",
      alt: 'Result "preview"',
    });

    expect(preview).toContain("border-primary");
    expect(preview).toContain('alt="Result &quot;preview&quot;"');
    expect(() =>
      imagePreview({
        state: "before",
        title: "Before",
        details: "",
        imagePath: "//example.com/image.jpg",
        alt: "Before",
      }),
    ).toThrow("same-origin");
  });
});
