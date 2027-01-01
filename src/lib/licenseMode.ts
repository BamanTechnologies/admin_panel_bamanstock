import { env } from '$env/dynamic/public';

/** How this deployment is licensed. */
export type LicenseMode = 'subscription' | 'sold';

/**
 * `PUBLIC_LICENSE_MODE=sold` hides billing (payments, invoices, pricing plans) and subscription
 * stats; anything else, including unset, keeps the hosted subscription behaviour.
 */
export function parseLicenseMode(value: string | null | undefined): LicenseMode {
	return value?.trim().toLowerCase() === 'sold' ? 'sold' : 'subscription';
}

// Read at runtime (not baked into the build) so one image serves both kinds of deployment.
export const licenseMode = parseLicenseMode(env.PUBLIC_LICENSE_MODE);

export const subscriptionsEnabled = licenseMode === 'subscription';
