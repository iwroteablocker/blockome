/** Types for the zero-dependency mock server, for TypeScript tests. */

export type MockAlbum = {
  id: string;
  index: number;
  title: string;
  user: string;
  videos: number;
  images: number;
  views: number;
  tags: string[];
  /** Named on the album page, reposters only to a logged-in visitor. */
  reposters: string[];
  commenters: string[];
};

export type MockFailure = "timeout" | "slow" | "lost" | "419" | "interstitial";

export type MockServer = {
  origin: string;
  /** `METHOD /path` of every request so far, oldest first. */
  requests: string[];
  /** Fails the next request whose path starts with `prefix`, once. */
  failNext(prefix: string, mode: MockFailure): void;
  /** Answers every later request as to a logged-out visitor. */
  setGuest(isGuest: boolean): void;
  /** Answers 410 for this album from now on. */
  removeAlbum(id: string): void;
  close(): Promise<void>;
};

export function album(index: number): MockAlbum;
export function startMockServer(port?: number): Promise<MockServer>;
