# App Store Screenshot Plan

The current app supports iPad in `app.json`, so App Store Connect may request iPad screenshots. Either keep iPad support and capture the required iPad assets, or intentionally remove iPad support before release.

## Recommended iPhone set

Capture clean screenshots from the production build in portrait at `1320 x 2868` pixels for the 6.9-inch iPhone slot. Apple accepts one to ten screenshots and can scale the highest-resolution screenshots to smaller supported displays.

Suggested order:

1. Welcome/authentication screen: “Find and book the right music talent.”
2. Organizer dashboard: search talent by skill and open a profile.
3. Talent profile: skills, location, pricing, and portfolio.
4. Opportunity gig detail: requirements, budget, and invite flow.
5. Messages: clear organizer and talent conversation list.
6. Booking detail: offer history, payment milestones, and next step.

## Recommended iPad set

Because the app currently supports tablets, capture portrait screenshots at `2064 x 2752` pixels for the 13-inch iPad slot. Use the same six scenes with a tablet-friendly layout.

## Capture rules

- Use real production-like demo accounts with fake personal data.
- Do not include red annotations, debug menus, Metro URLs, personal notifications, or passwords.
- Do not add transparent overlays or alpha channels.
- Keep the same language and ordering across the localization.
- Export PNG or JPEG files at the exact dimensions.
- Name files `01-welcome.png`, `02-organizer-dashboard.png`, and so on.

Apple specifications: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
