import { apiOrigin } from "./lib/origins";

// Browser monitoring is optional. Never collect form text, replay sessions or send URL parameters.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const applicationId = process.env.NEXT_PUBLIC_DD_APPLICATION_ID;
const clientToken = process.env.NEXT_PUBLIC_DD_CLIENT_TOKEN;
const service = "taskly-learn";
if (dsn) {
  void import("@sentry/browser")
    .then(({ init }) =>
      init({
        dsn,
        environment: "production",

        maxBreadcrumbs: 0,
        beforeSend: (event) => ({
          type: event.type,
          event_id: event.event_id,
          timestamp: event.timestamp,
          level: event.level,
          message: "Unhandled browser error",
          tags: { service },
          exception: {
            values: event.exception?.values?.map(({ type, stacktrace }) => ({
              type,
              value: "Browser exception",
              stacktrace: {
                frames: stacktrace?.frames?.map(({ filename, lineno, colno }) => ({
                  filename: filename?.split(/[?#]/)[0],
                  lineno,
                  colno,
                })),
              },
            })),
          },
        }),
      }),
    )
    .catch(() => {});
}
if (applicationId && clientToken) {
  void import("@datadog/browser-rum")
    .then(({ datadogRum }) =>
      datadogRum.init({
        applicationId,
        clientToken,
        service,
        env: "production",
        site: process.env.NEXT_PUBLIC_DD_SITE || "datadoghq.com",
        sessionReplaySampleRate: 0,
        defaultPrivacyLevel: "mask",
        trackUserInteractions: false,
        trackResources: true,
        beforeSend(event) {
          event.view.url = `${location.origin}/`;
          delete event.view.referrer;
          if (event.type === "resource") {
            if (
              ![
                `${apiOrigin}/api/catalog`,
                `${apiOrigin}/api/check`,
                `${location.origin}/api/overview`,
              ].includes(event.resource.url)
            )
              return false;
            return true;
          }
          return event.type === "view";
        },
      }),
    )
    .catch(() => {});
}
