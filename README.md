# Birthday Surprise Studio

A self-hosted, multi-recipient birthday surprise website. Each surprise gets its own unique share link and its own photos/audio/video/text. Includes a password-protected admin dashboard.

## Requirements
- Node.js 18+ (Node 20 LTS recommended)
- npm

## Run on Kali Linux
```bash
cd birthday-surprise-studio
cp .env.example .env
nano .env
npm install
npm start
```
Open `http://localhost:3000`. Admin login uses `ADMIN_USER` and `ADMIN_PASSWORD` from `.env`.

## Create a birthday link
1. Sign in at `/admin`.
2. Select **Create surprise**.
3. Add recipient, sender, birthday date, unlock code (optional), letter, final message, photos and optional audio/video.
4. Save. The dashboard shows a unique `/b/<slug>` link. Copy and share it.

Each surprise record has a separate database row and media files. Editing one does not alter another.

## Important notes
- This is a working self-hosted starter, not a managed SaaS service.
- SQLite and uploaded media are stored locally in `data/` and `uploads/`. Keep both folders backed up.
- For public internet deployment, use HTTPS, a persistent server/volume, strong admin credentials, and a production session store. Do not deploy on ephemeral serverless storage.
- The included Express memory session store is for local testing only; replace it with a persistent session store for production.
- Upload limits: 100 MB per file; accepted images, audio and video only.
- To let other people create their own links without giving them admin access, a separate public creator/account system would need to be added. In this starter, the site owner creates and manages all surprises from the admin dashboard.


## Balloon messages and cake cutting
The opening screen shows “A gift, just for you” with a Continue button. Continue starts the gift-opening animation and reveals the gift message saved in the admin editor/dashboard. The admin create/edit form includes a custom gift-box message and five separate balloon message fields. Opening the gift reveals the saved gift message. Each balloon displays its own saved message directly above it when popped. The birthday page includes a cake-cutting animation with a knife and two cake halves. Uploaded photos are shown in an automatic horizontal right-to-left slideshow.

## Deployment note
This project currently stores SQLite data and uploaded media on the local filesystem and uses the default in-memory Express session store. It is suitable for local/self-hosted testing, but it is **not production-ready for Vercel as-is**: serverless filesystems are ephemeral and in-memory sessions do not persist reliably. A Vercel deployment needs a hosted database, persistent object storage for uploaded media, and a persistent session store (or an equivalent auth/session setup).

### Navigation fix
After the cake-cutting animation, the next button now routes to the available content in order: photo gallery (if uploaded), audio/video (if uploaded), then the personal letter. This prevents the flow from pointing to a section that does not exist when no photos or media were added.
