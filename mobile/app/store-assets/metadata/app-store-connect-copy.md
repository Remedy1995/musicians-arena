# App Store Connect Copy

## App Information

**Name**

Musician's Arena

**Subtitle**

Book trusted music talent

**Bundle ID**

`com.remedy1995.musiciansarena`

**SKU**

`musicians-arena-ios-001`

**Primary category**

Music

**Secondary category**

Business

**Support URL**

`https://musicianz.site`

**Privacy Policy URL**

`https://musicianz.site/privacy.html`

Note: the page at `mobile/app/public/privacy.html` still has `[REPLACE: ...]` placeholders for the legal
entity name and privacy contact email. Fill those in and redeploy the web container
(`docker compose --profile gateway --env-file infra/.env.production -f docker-compose.prod.yml up -d --build`)
before this URL goes live in App Store Connect — Apple will reject a policy with visible placeholder text.

## Promotional Text

Discover musicians, compare talent, and move the right match into a clear booking.

## Description

Musician's Arena helps organizers discover, message, and book music talent for church services, weddings, celebrations, and live events. Talents can build a profile, showcase portfolio media, respond to opportunities, and manage bookings from one workspace.

FOR ORGANIZERS
• Search talent by skill and review profile details.
• Create opportunity gigs with event requirements and budget details.
• Invite a specific talent to an opportunity.
• Compare responses, message talent, and manage booking steps.
• Track deposits, confirmations, event readiness, and completion.

FOR TALENTS
• Create a talent profile with categories, location, pricing, and experience.
• Share photos, videos, audio samples, and hosted portfolio links.
• Discover open opportunities and express interest.
• Respond to invitations, accept offers, or send counteroffers.
• Keep conversations, bookings, and payment milestones organized.

BUILT FOR CLEARER BOOKINGS
Musician's Arena keeps the conversation and booking context together so both sides can understand the next step. Payment handling and release decisions follow the booking workflow configured by the platform.

Availability, pricing, and booking outcomes depend on the information supplied by each user and the agreed booking terms.

## Keywords

musicians,live music,event talent,weddings,church,booking,artists,organizers

## What's New

Initial release of Musician's Arena: discover talent, create opportunities, message, and manage bookings.
