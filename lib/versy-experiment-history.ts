import type { VersyReleaseReport } from "./versy-release-experiments";
import type { WidgetGuideReport } from "./versy-widget-guide-experiment";

// Read-only snapshot of experiment reporting before the Superwall cutover.
export const versyExperimentHistory = {
  "releaseExperiments": {
    "status": "ready",
    "asOf": 1796806525842,
    "softPaywallUpgrades": {
      "status": "ready",
      "rows": [
        {
          "placement": "onboarding_bible_widget",
          "label": "Bible Widget · Full",
          "surface": "Onboarding",
          "starts": 75,
          "trials": 75,
          "paid": 0
        },
        {
          "placement": "onboarding_bible_widget_learn",
          "label": "Bible Widget · Learn",
          "surface": "Onboarding",
          "starts": 41,
          "trials": 41,
          "paid": 0
        },
        {
          "placement": "onboarding_bible_widget_shorter",
          "label": "Bible Widget · Shorter",
          "surface": "Onboarding",
          "starts": 18,
          "trials": 18,
          "paid": 0
        },
        {
          "placement": "onboarding_recovery",
          "label": "Onboarding Recovery",
          "surface": "Onboarding",
          "starts": 4,
          "trials": 0,
          "paid": 4
        },
        {
          "placement": "reading_plans_upgrade",
          "label": "Reading Plans",
          "surface": "In-app",
          "starts": 0,
          "trials": 0,
          "paid": 0
        },
        {
          "placement": "christmas_reading_upgrade",
          "label": "Christmas Reading",
          "surface": "In-app",
          "starts": 0,
          "trials": 0,
          "paid": 0
        },
        {
          "placement": "themes_upgrade",
          "label": "Themes",
          "surface": "In-app",
          "starts": 0,
          "trials": 0,
          "paid": 0
        },
        {
          "placement": "verse_study_upgrade",
          "label": "Explain Verse",
          "surface": "In-app",
          "starts": 0,
          "trials": 0,
          "paid": 0
        },
        {
          "placement": "icons_upgrade",
          "label": "App Icons",
          "surface": "In-app",
          "starts": 0,
          "trials": 0,
          "paid": 0
        }
      ]
    },
    "experiments": [
      {
        "id": "versy_bottom_tabs_v1",
        "title": "Bottom tabs vs Control",
        "rows": [
          {
            "id": "bottom_tabs",
            "label": "Bottom tabs",
            "allocation": 70,
            "run": {
              "firstAt": 1796603479385,
              "asOf": 1796806525842
            },
            "users": 718,
            "sessions": 1265,
            "sessionsPerUserDay": 1.5198687091652763,
            "trials": 1,
            "paid": 2,
            "paidRate": 0.002785515320334262,
            "refundedUsers": 0,
            "refundRate": 0,
            "proceeds": 31.16,
            "proceedsVariance": 0.8519438048507436,
            "arpu": 0.0433983286908078,
            "matureD8Users": 0,
            "arpuD8": null
          },
          {
            "id": "control",
            "label": "Control",
            "allocation": 30,
            "run": {
              "firstAt": 1796605315298,
              "asOf": 1796806525842
            },
            "users": 269,
            "sessions": 429,
            "sessionsPerUserDay": 1.4489826941214237,
            "trials": 1,
            "paid": 3,
            "paidRate": 0.011152416356877323,
            "refundedUsers": 0,
            "refundRate": 0,
            "proceeds": 87.63,
            "proceedsVariance": 9.660783465571786,
            "arpu": 0.3257620817843866,
            "matureD8Users": 0,
            "arpuD8": null
          }
        ],
        "excludedConflicts": 0
      },
      {
        "id": "versy_paywall_access_140_v1",
        "title": "Soft vs Hard paywall",
        "rows": [
          {
            "id": "soft",
            "label": "Soft paywall",
            "allocation": 50,
            "run": {
              "firstAt": 1796603432511,
              "asOf": 1796806525842
            },
            "users": 754,
            "sessions": 1051,
            "sessionsPerUserDay": 1.1525706944472098,
            "trials": 134,
            "paid": 4,
            "paidRate": 0.005305039787798408,
            "refundedUsers": 0,
            "refundRate": 0,
            "proceeds": 59.31,
            "proceedsVariance": 1.1940158659790592,
            "arpu": 0.0786604774535809,
            "matureD8Users": 0,
            "arpuD8": null
          },
          {
            "id": "hard",
            "label": "Hard paywall",
            "allocation": 50,
            "run": {
              "firstAt": 1796603328461,
              "asOf": 1796806525842
            },
            "users": 739,
            "sessions": 1113,
            "sessionsPerUserDay": 1.256525819610991,
            "trials": 107,
            "paid": 22,
            "paidRate": 0.029769959404600813,
            "refundedUsers": 0,
            "refundRate": 0,
            "proceeds": 376.39000000000004,
            "proceedsVariance": 8.854145612066494,
            "arpu": 0.5093234100135319,
            "matureD8Users": 0,
            "arpuD8": null
          }
        ],
        "excludedConflicts": 0
      },
      {
        "id": "versy_paywall_weekly_monthly_v1",
        "title": "Weekly vs Monthly",
        "rows": [
          {
            "id": "weekly",
            "label": "Weekly · no trial",
            "allocation": 50,
            "run": {
              "firstAt": 1796766805028,
              "asOf": 1796806525842
            },
            "users": 15,
            "sessions": 16,
            "sessionsPerUserDay": 3.216655305060385,
            "trials": 5,
            "paid": 2,
            "paidRate": 0.13333333333333333,
            "refundedUsers": 0,
            "refundRate": 0,
            "proceeds": 23.61,
            "proceedsVariance": 24.711082857142873,
            "arpu": 1.574,
            "matureD8Users": 0,
            "arpuD8": null
          },
          {
            "id": "monthly",
            "label": "Monthly · no trial",
            "allocation": 50,
            "run": {
              "firstAt": 1796766897211,
              "asOf": 1796806525842
            },
            "users": 21,
            "sessions": 24,
            "sessionsPerUserDay": 3.7706544525781105,
            "trials": 1,
            "paid": 0,
            "paidRate": 0,
            "refundedUsers": 0,
            "refundRate": null,
            "proceeds": 0,
            "proceedsVariance": 0,
            "arpu": 0,
            "matureD8Users": 0,
            "arpuD8": null
          }
        ],
        "excludedConflicts": 0
      }
    ]
  },
  "widgetGuideExperiment": {
    "id": "versy_widget_guide_v1",
    "status": "ready",
    "asOf": "2026-12-09T08:55:25.852Z",
    "rows": [
      {
        "id": "legacy_half_phone",
        "label": "Previous · Half-phone animations",
        "allocation": 50,
        "users": 39,
        "installed": 9,
        "matureUsers": 0,
        "matureInstalled": 0,
        "installRateD7": null,
        "firstExposure": "2026-12-08T21:53:32.766Z"
      },
      {
        "id": "continuous_lock_screen",
        "label": "New · Continuous Lock Screen animation",
        "allocation": 50,
        "users": 30,
        "installed": 5,
        "matureUsers": 0,
        "matureInstalled": 0,
        "installRateD7": null,
        "firstExposure": "2026-12-08T22:08:10.040Z"
      }
    ]
  }
} satisfies {
  releaseExperiments: VersyReleaseReport;
  widgetGuideExperiment: WidgetGuideReport;
};
