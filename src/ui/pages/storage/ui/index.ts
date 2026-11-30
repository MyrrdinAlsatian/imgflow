import type {
  LocalStorageStatus,
  S3Location,
  StorageOverview,
} from "../../../../application/service-overview.ts";
import { render } from "../../../shared/lib/render.ts";

function location(value: S3Location | null) {
  if (!value) return null;

  const status = {
    unverified: "Not checked",
    unused: "Not used by a pipeline",
    failed: "Check failed; see service logs",
    readable: "Readable",
  }[value.result.status];

  return {
    ...value,
    status,
    volume:
      value.result.bytes === null
        ? "Not available"
        : `${new Intl.NumberFormat("en").format(value.result.bytes)} bytes`,
    address: `s3://${value.bucket}`,
    displayPrefixes: value.prefixes.map((prefix) => prefix || "(bucket root)"),
  };
}

function localStatus(status: LocalStorageStatus): string {
  return {
    present: "Directory exists",
    missing: "Directory unavailable",
    unknown: "Could not check directory; see service logs",
  }[status];
}

/** Renders storage settings and the result of the most recent explicit check. */
export function storageSettings(overview: StorageOverview): string {
  return render("pages/storage/ui/storage", {
    routes: overview.routes.map((route) => ({
      ...route,
      inputStatusLabel: localStatus(route.inputStatus),
      outputStatusLabel: localStatus(route.outputStatus),
      displayS3InputPrefix: route.s3InputPrefix === "" ? "(bucket root)" : route.s3InputPrefix,
    })),
    source: location(overview.source),
    destination: location(overview.destination),
  });
}
