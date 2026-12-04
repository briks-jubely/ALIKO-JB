# Course files and Firebase setup

The course editor stores course details and file metadata in Cloud Firestore. Original file bytes are stored in Cloud Storage under `courses/{courseId}/`. Firestore keeps the Storage path rather than a public download URL, so file reads still pass through Firebase Storage Rules.

## Supported files

The local editor accepts raster images (JPG, PNG, WebP, GIF, AVIF), PDF, Microsoft Word/Excel/PowerPoint, TXT/CSV/RTF, EPUB, ZIP, MP3/WAV/OGG/M4A, and MP4/WebM/MOV. Executable and script file types are excluded. The client and Storage Rules both cap each file at 50 MB; the editor caps each course at 15 files. Uploads are resumable and the editor exposes progress, pause, resume, and cancel controls.

Admins can add, replace, or remove course files. Deleting a course removes its stored files before deleting its Firestore record. Published free course files can be read by visitors; unpublished and paid course files are restricted to admins. Payment-based access is not implemented yet.

## Required Firebase setup

These files are local configuration only. They are not deployed by the existing Hosting workflow.

1. Confirm that Cloud Storage is enabled for the Firebase project and that its bucket name matches `storageBucket` in `src/lib/firebase.js`.
2. Configure browser CORS for authenticated `getBlob()` downloads. Firebase's Web documentation requires CORS for direct SDK downloads. With Google Cloud CLI installed and authenticated, from this project directory run:

   ```powershell
   gsutil cors set storage.cors.json gs://aliko-jb-academy.appspot.com
   ```

3. Review `firestore.rules` and `storage.rules`. To publish those rules after explicit approval, run:

   ```powershell
   firebase deploy --only firestore:rules
   firebase deploy --only storage
   ```

   Storage Rules that read Firestore user/course records may prompt Firebase to enable the cross-service permissions. Review the requested permission before accepting it.
4. The initial admin profile must be assigned securely after the account exists: set `role` to `admin` on that account's `/users/{uid}` document using an authorized Firebase Admin method. Do not add a client-side self-promotion path.

The CORS file currently allows the local Vite origins on ports 5173 and 5174 and `https://aliko-jb-academy.web.app`. Add any real custom hosting domain before using direct browser downloads there.
