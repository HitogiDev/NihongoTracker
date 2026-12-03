import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import axios from 'axios';
import qs from 'qs';
import User from '../models/user.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { IPatreonIdentityResponse } from '../types.js';
import { containsOffensiveText } from '../constants/profanityFilter.js';

function normalizeBaseUrl(value?: string): string {
  if (!value) {
    return '';
  }

  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  return `https://${trimmed}`;
}

function isLocalUrl(value: string): boolean {
  try {
    const {hostname} = new URL(value);
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  } catch {
    return /localhost|127\.0\.0\.1|\[::1\]/i.test(value);
  }
}

function getFirstHeaderValue(
  value: string | string[] | undefined
): string | undefined {
  if (!value) {
    return undefined;
  }

  const raw = Array.isArray(value) ? value[0] : value;
  return raw.split(',')[0]?.trim();
}

function getRequestOrigin(req?: Request): string {
  if (!req) {
    return '';
  }

  const forwardedProto = getFirstHeaderValue(req.headers['x-forwarded-proto']);
  const forwardedHost = getFirstHeaderValue(req.headers['x-forwarded-host']);
  const host = forwardedHost || req.get('host') || '';

  if (!host) {
    return '';
  }

  const protocol = forwardedProto || req.protocol || 'https';
  return `${protocol}://${host}`.replace(/\/+$/, '');
}

// Helper function to get backend and frontend URLs
function getUrls(req?: Request) {
  const isProduction = process.env.NODE_ENV === 'production';
  const requestOrigin = normalizeBaseUrl(getRequestOrigin(req));

  // Production uses one canonical public origin.
  if (isProduction) {
    const productionDomain = normalizeBaseUrl(process.env.PROD_DOMAIN);
    const canonicalUrl = productionDomain;
    return {
      backendUrl: canonicalUrl.replace(/\/+$/, ''),
      frontendUrl: canonicalUrl.replace(/\/+$/, ''),
    };
  }

  const configuredBackendUrl = normalizeBaseUrl(
    process.env.BACKEND_PUBLIC_URL || process.env.BACKEND_URL
  );
  const configuredFrontendUrl = normalizeBaseUrl(process.env.FRONTEND_URL);
  const rejectLocalhost = false;

  let backendUrl = configuredBackendUrl;
  if (!backendUrl || (rejectLocalhost && isLocalUrl(backendUrl))) {
    backendUrl = requestOrigin || configuredBackendUrl;
  }

  let frontendUrl = configuredFrontendUrl;
  if (!frontendUrl || (rejectLocalhost && isLocalUrl(frontendUrl))) {
    frontendUrl = requestOrigin || configuredFrontendUrl || backendUrl;
  }

  return {
    backendUrl: backendUrl.replace(/\/+$/, ''),
    frontendUrl: frontendUrl.replace(/\/+$/, ''),
  };
}

// Link Patreon account (user-initiated)
// NOTE: This method is deprecated. Users should use OAuth flow instead.
export async function linkPatreonAccount(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { patreonEmail } = req.body;
    const {user} = res.locals;

    // Email is now optional - OAuth is the preferred method
    if (patreonEmail && typeof patreonEmail === 'string') {
      user.patreon = {
        ...user.patreon,
        patreonEmail: patreonEmail.toLowerCase().trim(),
        lastChecked: new Date(),
      };

      await user.save();

      res.status(200).json({
        message:
          'Patreon email saved. Please use OAuth flow for full verification and benefits.',
        patreon: {
          patreonEmail: user.patreon.patreonEmail,
          tier: user.patreon.tier,
          isActive: user.patreon.isActive,
        },
      });
    } else {
      return next(
        apiError(
          'patreon.useOauthFlow',
          400,
          'Please use the OAuth flow to link your Patreon account'
        )
      );
    }
  } catch (error) {
    next(error);
  }
}

// Unlink Patreon account
export async function unlinkPatreonAccount(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {user} = res.locals;

    user.patreon = {
      patreonId: undefined,
      patreonEmail: undefined,
      tier: null,
      isActive: false,
      lastChecked: new Date(),
    };

    await user.save();

    res.status(200).json({
      message: 'Patreon account unlinked successfully',
    });
  } catch (error) {
    next(error);
  }
}

// Update custom badge text (Enthusiast+ only)
export async function updateCustomBadgeText(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { customBadgeText } = req.body;
    const {user} = res.locals;

    // Check if user has Enthusiast or Consumer tier
    if (
      !user.patreon?.isActive ||
      (user.patreon.tier !== 'enthusiast' && user.patreon.tier !== 'consumer')
    ) {
      return next(
        apiError(
          'patreon.badgeTextTierRequired',
          403,
          'Custom badge text is only available for Enthusiast and Consumer tier supporters'
        )
      );
    }

    // Validate badge text length
    if (customBadgeText && customBadgeText.length > 20) {
      return next(
        apiError('patreon.badgeTextTooLong', 400, 'Custom badge text must be 20 characters or less')
      );
    }

    // Reject slurs / strong profanity in the public-facing badge text
    if (customBadgeText && containsOffensiveText(customBadgeText)) {
      return next(
        apiError(
          'patreon.badgeTextNotAllowed',
          400,
          'Custom badge text contains language that is not allowed'
        )
      );
    }

    // Update custom badge text
    user.patreon.customBadgeText = customBadgeText?.trim() || '';
    await user.save();

    res.status(200).json({
      message: 'Custom badge text updated successfully',
      user: {
        _id: user._id,
        username: user.username,
        displayName: user.displayName ?? null,
        discordId: user.discordId,
        about: user.about,
        stats: user.stats,
        avatar: user.avatar,
        banner: user.banner,
        titles: user.titles,
        roles: user.roles,
        settings: user.settings,
        patreon: user.patreon,
      },
    });
  } catch (error) {
    next(error);
  }
}

// Update badge colors (Consumer only)
export async function updateBadgeColors(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { badgeColor, badgeTextColor } = req.body;
    const {user} = res.locals;

    // Check if user has Consumer tier
    if (!user.patreon?.isActive || user.patreon.tier !== 'consumer') {
      return next(
        apiError(
          'patreon.badgeColorTierRequired',
          403,
          'Custom badge colors are only available for Consumer tier supporters'
        )
      );
    }

    // Validate color format (hex or special values)
    const hexColorRegex = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
    const validSpecialColors = ['rainbow', 'primary', 'secondary'];
    const validTextColors = [
      'primary-content',
      'secondary-content',
      ...validSpecialColors,
    ];

    if (
      badgeColor &&
      badgeColor !== '' &&
      !hexColorRegex.test(badgeColor) &&
      !validSpecialColors.includes(badgeColor)
    ) {
      return next(
        apiError(
          'patreon.invalidBadgeColor',
          400,
          'Badge color must be a valid hex color, "rainbow", "primary", or "secondary"'
        )
      );
    }

    if (
      badgeTextColor &&
      badgeTextColor !== '' &&
      !hexColorRegex.test(badgeTextColor) &&
      !validTextColors.includes(badgeTextColor)
    ) {
      return next(
        apiError(
          'patreon.invalidBadgeTextColor',
          400,
          'Badge text color must be a valid hex color, "primary-content", or "secondary-content"'
        )
      );
    }

    // Update badge colors
    user.patreon.badgeColor = badgeColor?.trim() || '';
    user.patreon.badgeTextColor = badgeTextColor?.trim() || '';
    await user.save();

    res.status(200).json({
      message: 'Badge colors updated successfully',
      user: {
        _id: user._id,
        username: user.username,
        displayName: user.displayName ?? null,
        discordId: user.discordId,
        about: user.about,
        stats: user.stats,
        avatar: user.avatar,
        banner: user.banner,
        titles: user.titles,
        roles: user.roles,
        settings: user.settings,
        patreon: user.patreon,
      },
    });
  } catch (error) {
    next(error);
  }
}

// Toggle the public tier badge (any active supporter)
export async function updateBadgeVisibility(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { hideBadge } = req.body;
    const {user} = res.locals;

    if (typeof hideBadge !== 'boolean') {
      return next(
        apiError(
          'patreon.invalidBadgeVisibility',
          400,
          'hideBadge must be a boolean'
        )
      );
    }

    if (!user.patreon?.isActive || !user.patreon.tier) {
      return next(
        apiError(
          'patreon.badgeVisibilityTierRequired',
          403,
          'Badge visibility can only be changed by active supporters'
        )
      );
    }

    user.patreon.hideBadge = hideBadge;
    await user.save();

    res.status(200).json({
      message: 'Badge visibility updated successfully',
      hideBadge: user.patreon.hideBadge,
    });
  } catch (error) {
    next(error);
  }
}

// Patreon webhook handler
export async function handlePatreonWebhook(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const signature = req.headers['x-patreon-signature'] as string;
    const webhookSecret = process.env.PATREON_WEBHOOK_SECRET;

    if (!webhookSecret) {
      return res.status(500).json({ error: 'Webhook not configured' });
    }

    if (!signature) {
      return res.status(403).json({ error: 'Missing signature' });
    }

    // ✅ IMPORTANTE: req.body debe estar como string RAW para verificar firma
    // Express debe usar express.raw() o bodyParser.raw() para webhooks
    const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body);

    // Verify webhook signature using MD5 HMAC
    const hmac = crypto.createHmac('md5', webhookSecret);
    const digest = hmac.update(rawBody).digest('hex');

    if (signature !== digest) {
      return res.status(403).json({ error: 'Invalid signature' });
    }

    const event = req.body;
    const eventType = req.headers['x-patreon-event'] as string;

    // Handle different webhook events
    switch (eventType) {
      case 'members:pledge:create':
      case 'members:pledge:update':
        await handlePledgeCreateOrUpdate(event);
        break;

      case 'members:pledge:delete':
        await handlePledgeDelete(event);
        break;

      default:
        break; // Ignore other events for now
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('❌ Patreon webhook error:', error);
    return next(error);
  }
}

async function handlePledgeCreateOrUpdate(event: any) {
  try {
    // Get user ID from the relationships (member event)
    const patronId = event.data?.relationships?.user?.data?.id;
    const patronEmail = event.data?.attributes?.email;
    const currentlyEntitledTiers =
      event.data?.relationships?.currently_entitled_tiers?.data || [];

    if (!patronId) {
      return;
    }

    let tier: 'donator' | 'enthusiast' | 'consumer' | null = null;

    const included = event.included || [];
    for (const tierData of currentlyEntitledTiers) {
      const tierDetails = included.find(
        (item: any) => item.type === 'tier' && item.id === tierData.id
      );

      if (tierDetails?.attributes?.title) {
        const tierTitle = tierDetails.attributes.title.toLowerCase();

        // Map tier titles to internal tier names
        if (
          tierTitle.includes('consumer') ||
          tierTitle.includes('avid consumer')
        ) {
          tier = 'consumer';
          break; // Consumer is highest, use it if found
        } else if (
          tierTitle.includes('enthusiast') ||
          tierTitle.includes('immersion enthusiast')
        ) {
          tier = 'enthusiast';
        } else if (tierTitle.includes('donator') && !tier) {
          tier = 'donator';
        }
      }
    }

    // If no tier found but they have entitled tiers, log for debugging
    if (!tier && currentlyEntitledTiers.length > 0) {
      console.warn(
        'Could not determine tier from titles:',
        currentlyEntitledTiers.map((t: any) => {
          const details = included.find(
            (item: any) => item.type === 'tier' && item.id === t.id
          );
          return details?.attributes?.title;
        })
      );
    }

    const user = await User.findOne({
      'patreon.patreonId': patronId,
    });

    if (!user) {
      throw apiError('user.notFound', 404, 'User not found');
    }

    user.patreon = {
      ...user.patreon,
      patreonId: patronId,
      patreonEmail: patronEmail?.toLowerCase(),
      tier,
      isActive: true,
      lastChecked: new Date(),
    };

    return await user.save();
  } catch (error) {
    return null;
  }
}

// Helper function to handle pledge deletion
async function handlePledgeDelete(event: any) {
  try {
    const patronId =
      event.data?.relationships?.user?.data?.id ?? event.data?.id;

    if (!patronId) {
      return;
    }

    // Find user by Patreon ID
    const user = await User.findOne({ 'patreon.patreonId': patronId });

    if (user) {
      user.patreon = {
        ...user.patreon,
        tier: null,
        isActive: false,
        lastChecked: new Date(),
      };

      await user.save();
    }
  } catch (error) {
    console.error('Error handling pledge delete:', error);
  }
}

// Get current Patreon status
export async function getPatreonStatus(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {user} = res.locals;

    res.status(200).json({
      patreonEmail: user.patreon?.patreonEmail,
      patreonId: user.patreon?.patreonId,
      tier: user.patreon?.tier,
      isActive: user.patreon?.isActive || false,
      lastChecked: user.patreon?.lastChecked,
      customBadgeText: user.patreon?.customBadgeText,
      badgeColor: user.patreon?.badgeColor,
      badgeTextColor: user.patreon?.badgeTextColor,
      hideBadge: user.patreon?.hideBadge ?? false,
    });
  } catch (error) {
    next(error);
  }
}

export async function recheckPatreonMembership(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { user } = res.locals;

    if (!user.patreon?.patreonId) {
      return next(
        apiError(
          'patreon.notLinked',
          400,
          'Link a Patreon account before checking its membership'
        )
      );
    }

    const result = await checkPatreonMembershipForUser(user._id.toString());
    if (!result) {
      return next(
        apiError(
          'patreon.membershipCheckFailed',
          502,
          'Could not check Patreon membership. Try again or reconnect Patreon.'
        )
      );
    }

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function initiatePatreonOAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {user} = res.locals;
    const clientId = process.env.PATREON_CLIENT_ID;

    const { backendUrl } = getUrls(req);

    if (!backendUrl) {
      console.error('Patreon OAuth base URL is not configured');
      return next(
        apiError('patreon.oauthNotConfigured', 500, 'OAuth is not configured properly on this server')
      );
    }

    const redirectUri = `${backendUrl}/api/patreon/oauth/callback`;

    if (!clientId) {
      return next(
        apiError('patreon.notConfigured', 500, 'Patreon OAuth is not configured on this server')
      );
    }

    const state = crypto.randomBytes(32).toString('hex');

    oauthStateStore.set(state, {
      userId: user._id.toString(),
      createdAt: Date.now(),
    });

    cleanupOAuthStates();

    // Construct Patreon authorization URL
    const authUrl = new URL('https://www.patreon.com/oauth2/authorize');
    authUrl.searchParams.append('response_type', 'code');
    authUrl.searchParams.append('client_id', clientId);
    authUrl.searchParams.append('redirect_uri', redirectUri);

    authUrl.searchParams.append(
      'scope',
      'identity identity[email] identity.memberships'
    );
    authUrl.searchParams.append('state', state);

    res.status(200).json({
      authUrl: authUrl.toString(),
      message: 'Redirect user to this URL to authorize',
    });
  } catch (error) {
    next(error);
  }
}

export async function handlePatreonOAuthCallback(
  req: Request,
  res: Response,
  _next: NextFunction
) {
  let oauthStage = 'parse callback';

  try {
    const { code, state } = req.query;
    const { backendUrl, frontendUrl } = getUrls(req);

    if (!code || !state) {
      return res.redirect(
        `${frontendUrl}/settings?patreon=error&message=missing_params`
      );
    }

    // Verify state to prevent CSRF
    const stateData = oauthStateStore.get(state as string);
    if (!stateData) {
      return res.redirect(
        `${frontendUrl}/settings?patreon=error&message=invalid_state`
      );
    }

    oauthStateStore.delete(state as string);

    const clientId = process.env.PATREON_CLIENT_ID;
    const clientSecret = process.env.PATREON_CLIENT_SECRET;
    const redirectUri = `${backendUrl}/api/patreon/oauth/callback`;

    if (!clientId || !clientSecret) {
      return res.redirect(
        `${frontendUrl}/settings?patreon=error&message=oauth_not_configured`
      );
    }

    oauthStage = 'exchange authorization code';
    // Exchange code for access token
    const tokenResponse = await axios.post(
      'https://www.patreon.com/api/oauth2/token',
      qs.stringify({
        code,
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    const {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: expiresIn,
    } = tokenResponse.data;

    const userFields = 'email,full_name,is_email_verified';
    const memberFields = 'patron_status,currently_entitled_amount_cents';
    const tierFields = 'title,amount_cents';

    const includes =
      'memberships,memberships.currently_entitled_tiers,memberships.campaign';

    oauthStage = 'fetch Patreon identity';
    const identityResponse = await axios.get<IPatreonIdentityResponse>(
      'https://www.patreon.com/api/oauth2/v2/identity',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params: {
          'fields[user]': userFields,
          'fields[member]': memberFields,
          'fields[tier]': tierFields,
          include: includes,
        },
      }
    );

    oauthStage = 'read membership data';
    const patreonData = identityResponse.data.data;
    const patreonId = patreonData.id;
    const patreonEmail = patreonData.attributes?.email;

    // Get membership information
    const memberships =
      identityResponse.data.included?.filter(
        (item) => item.type === 'member'
      ) || [];

    // Find active membership (if any)
    const activeMembership = memberships.find((membership) => {
      const campaignId = membership.relationships?.campaign?.data?.id;
      return (
        Boolean(campaignId) &&
        campaignId === process.env.PATREON_CAMPAIGN_ID &&
        membership.attributes?.patron_status === 'active_patron'
      );
    });

    // Para acceder a los tiers:
    const tiers =
      identityResponse.data.included?.filter((item) => item.type === 'tier') ||
      [];

    const campaignTier = tiers.find((tier) => (
        activeMembership &&
        activeMembership.relationships?.currently_entitled_tiers?.data?.some(
          (entitledTier) => entitledTier.id === tier.id
        )
      ));

    const campaignTierTitle: string | undefined | null =
      campaignTier?.attributes?.title?.toLowerCase();
    let tier: 'donator' | 'enthusiast' | 'consumer' | null = null;
    if (
      campaignTierTitle?.includes('consumer') ||
      campaignTierTitle?.includes('avid consumer')
    ) {
      tier = 'consumer';
    } else if (
      campaignTierTitle?.includes('enthusiast') ||
      campaignTierTitle?.includes('immersion enthusiast')
    ) {
      tier = 'enthusiast';
    } else if (campaignTierTitle?.includes('donator')) {
      tier = 'donator';
    }

    const isActive = !!activeMembership;

    const existingUser = await User.findOne({
      'patreon.patreonId': patreonId,
      _id: { $ne: stateData.userId },
    });

    if (existingUser) {
      return res.redirect(
        `${frontendUrl}/settings?patreon=error&message=account_already_linked`
      );
    }

    oauthStage = 'load tracker account';
    const user = await User.findById(stateData.userId);

    if (!user) {
      return res.redirect(
        `${frontendUrl}/settings?patreon=error&message=user_not_found`
      );
    }

    const tokenExpiry = new Date(Date.now() + expiresIn * 1000);

    user.patreon = {
      ...user.patreon,
      patreonId,
      patreonEmail: patreonEmail?.toLowerCase() || undefined,
      patreonAccessToken: accessToken,
      patreonRefreshToken: refreshToken,
      patreonTokenExpiry: tokenExpiry,
      tier,
      isActive,
      lastChecked: new Date(),
    };

    oauthStage = 'save Patreon link';
    await user.save();

    // Redirect to frontend with success
    const membershipMessage = isActive ? '' : '&message=no_active_membership';
    res.redirect(
      `${frontendUrl}/settings?patreon=success${membershipMessage}`
    );
  } catch (error: unknown) {
    const axiosError = axios.isAxiosError(error) ? error : undefined;
    const responseBody = axiosError?.response?.data;
    const providerBody =
      typeof responseBody === 'object' && responseBody !== null
        ? (responseBody as Record<string, unknown>)
        : undefined;

    console.error('Patreon OAuth callback failed', {
      stage: oauthStage,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorMessage: error instanceof Error ? error.message : String(error),
      httpStatus: axiosError?.response?.status,
      providerCode:
        typeof providerBody?.error === 'string'
          ? providerBody.error
          : undefined,
      providerDescription:
        typeof providerBody?.error_description === 'string'
          ? providerBody.error_description
          : undefined,
    });

    const { frontendUrl } = getUrls(req);
    res.redirect(`${frontendUrl}/settings?patreon=error&message=oauth_failed`);
  }
}

export async function refreshPatreonToken(
  userId: string
): Promise<string | null> {
  try {
    const user = await User.findById(userId).select(
      '+patreon.patreonRefreshToken'
    );

    if (!user?.patreon?.patreonRefreshToken) {
      return null;
    }

    const clientId = process.env.PATREON_CLIENT_ID;
    const clientSecret = process.env.PATREON_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return null;
    }

    const tokenResponse = await axios.post(
      'https://www.patreon.com/api/oauth2/token',
      {
        grant_type: 'refresh_token',
        refresh_token: user.patreon.patreonRefreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      },
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    const {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: expiresIn,
    } = tokenResponse.data;

    // Update tokens
    user.patreon.patreonAccessToken = accessToken;
    user.patreon.patreonRefreshToken = refreshToken;
    user.patreon.patreonTokenExpiry = new Date(Date.now() + expiresIn * 1000);

    await user.save();

    return accessToken;
  } catch (error) {
    return null;
  }
}

const oauthStateStore = new Map<
  string,
  { userId: string; createdAt: number }
>();

// Clean up old OAuth states (older than 10 minutes)
function cleanupOAuthStates() {
  const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
  for (const [state, data] of oauthStateStore.entries()) {
    if (data.createdAt < tenMinutesAgo) {
      oauthStateStore.delete(state);
    }
  }
}

export async function checkPatreonMembershipForUser(userId: string): Promise<{
  tier: string | null;
  isActive: boolean;
  updated: boolean;
} | null> {
  try {
    const user = await User.findById(userId).select(
      '+patreon.patreonAccessToken +patreon.patreonRefreshToken'
    );

    if (!user?.patreon?.patreonId) return null;

    let accessToken = user.patreon.patreonAccessToken;

    // Refresh the token if it has expired or is missing
    if (
      !accessToken ||
      (user.patreon.patreonTokenExpiry &&
        new Date() >= user.patreon.patreonTokenExpiry)
    ) {
      accessToken = (await refreshPatreonToken(userId)) ?? undefined;
      if (!accessToken) {
        return null;
      }
    }

    const identityResponse = await axios.get<IPatreonIdentityResponse>(
      'https://www.patreon.com/api/oauth2/v2/identity',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          'fields[user]': 'email',
          'fields[member]':
            'patron_status,currently_entitled_amount_cents,pledge_relationship_start',
          'fields[tier]': 'title,amount_cents',
          include:
            'memberships,memberships.currently_entitled_tiers,memberships.campaign',
        },
      }
    );

    const memberships =
      identityResponse.data.included?.filter(
        (item) => item.type === 'member'
      ) || [];

    const activeMembership = memberships.find((membership) => {
      const campaignId = membership.relationships?.campaign?.data?.id;
      return (
        Boolean(campaignId) &&
        campaignId === process.env.PATREON_CAMPAIGN_ID &&
        membership.attributes?.patron_status === 'active_patron'
      );
    });

    const tiers =
      identityResponse.data.included?.filter((item) => item.type === 'tier') ||
      [];

    const campaignTier = tiers.find((t) =>
      activeMembership?.relationships?.currently_entitled_tiers?.data?.some(
        (et) => et.id === t.id
      )
    );

    const titleLower = campaignTier?.attributes?.title?.toLowerCase() ?? '';
    let tier: 'donator' | 'enthusiast' | 'consumer' | null = null;
    if (
      titleLower.includes('consumer') ||
      titleLower.includes('avid consumer')
    ) {
      tier = 'consumer';
    } else if (
      titleLower.includes('enthusiast') ||
      titleLower.includes('immersion enthusiast')
    ) {
      tier = 'enthusiast';
    } else if (titleLower.includes('donator')) {
      tier = 'donator';
    }

    const isActive = !!activeMembership;
    const changed =
      user.patreon.tier !== tier || user.patreon.isActive !== isActive;

    user.patreon.tier = tier;
    user.patreon.isActive = isActive;
    user.patreon.memberSince = activeMembership?.attributes
      ?.pledge_relationship_start
      ? new Date(activeMembership.attributes.pledge_relationship_start)
      : user.patreon.memberSince;
    user.patreon.lastChecked = new Date();
    await user.save();

    return { tier, isActive, updated: changed };
  } catch (error) {
    return null;
  }
}
