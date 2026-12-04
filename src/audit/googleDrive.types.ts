export class DriveError extends Error {}

export interface DriveFile {
  name: string;
  mimeType: string;
  /** Text, or bytes for binary files such as PDFs. */
  content: string | Uint8Array;
}

export interface DriveFolder {
  id: string;
  name: string;
  url: string;
}
