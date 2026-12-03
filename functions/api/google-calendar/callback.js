import { handleGoogleCalendarCallback } from '../google-calendar.js';
export async function onRequest({request,env}){
 return handleGoogleCalendarCallback(request,env);
}
