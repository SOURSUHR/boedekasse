import PocketBase from 'pocketbase';
import { env } from '$env/dynamic/public';

// Når appen serves fra PocketBase (pb_public) eller via Vite-proxy er API'et på samme origin.
export const pb = new PocketBase(env.PUBLIC_PB_URL || '/');
pb.autoCancellation(false);
