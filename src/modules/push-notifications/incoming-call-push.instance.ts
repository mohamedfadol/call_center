import { IncomingCallDispatcher } from './incoming-call-dispatcher';
import { sendIncomingCallPush } from './incoming-call-push.service';
export const incomingCallDispatcher = new IncomingCallDispatcher(sendIncomingCallPush);
