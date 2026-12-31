# Onboarding

An organization can offer project setup through a public scheduler. After booking a meeting, a potential client can name a project, describe it, and upload files for their Guide.

## Scheduler-created projects

- A public scheduler can opt in to `projectOnboarding: "project-n03"`. Private and unconfigured schedulers don't offer it.
- The booking confirmation offers **Set up your project** to the signed-in booking client. **Log in to set up your project** sends a login code to the booking email and opens `/verify`. Someone signed in as a different account must explicitly switch accounts to request the code.
- `/onboarding` is the potential client’s home. Each meeting card shows the time, Guide, join details, and controls to change the time or cancel. Eligible bookings show project setup directly below the card. A link with `?meeting=…` puts that booking first. Older `/meetings` links lead here too.
- Once the client names the project, the Daily Log editor replaces the name field. It autosaves the brief and accepts inline attachments through **add file**, `/files`, or pasted images. Each booking has its own editor. Files go to the Guide immediately (20 files maximum, 10 MB each). Removing an inline reference leaves the uploaded copy with the Guide.
- Clients can tap photo thumbnails to zoom in. Guides see uncropped photos and playable videos alongside captions in the brief. Media without an inline reference appears below the text. Original downloads remain available for formats the browser cannot play.
- **Writing prompts** opens a menu on desktop and a bottom sheet on phones. Choosing a question inserts a level-two heading at the cursor. If the line already contains text, the heading goes immediately above it and the cursor returns to the text. Only prompts without a matching heading appear. Once all headings are present, the menu disappears.
- The meeting's assigned Guide owns the project in that organization. The booking links to one project, including when the meeting moves. Moving a meeting does not transfer project ownership.
- Project onboarding does not grant a project sharing role. It does not open the Vault, the project map, or Guide tools. Cancelling the meeting closes this access without deleting the Guide's materials.
- The project starts with `README.md` and `onboarding/` containing the OxMarkdown brief in `description.txt` and the uploads. Guides see an always-visible **Project onboarding** Markdown card with formatted text, captions and download links for verified uploads. Unlike a project started in the Maker, it has no automatic Orient camp. Guides use **Plan route** to create the first Camps after reviewing the material and meeting the client.
