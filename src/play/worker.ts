import { createSession, type Request } from './session';

const session = createSession();
self.onmessage = ({ data }: MessageEvent<Request>) => self.postMessage(session(data));
