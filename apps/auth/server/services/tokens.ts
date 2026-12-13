import { Response } from 'express'
import jwt, { Secret } from 'jsonwebtoken'
import {
  jwtSecret, refreshTokenSecret, tokenExpiration,
  cookieTokenExpiration, cookieBaseDomain
} from '../../config';

export function verifyToken(token: string, tenant: string) {
  if (!token.trim()) {
    return Promise.reject()
  }
  return verify(token, tenant, jwtSecret)
}

export function verifyRefreshToken(refreshToken: string, tenant: string) {
  return verify(refreshToken, tenant, refreshTokenSecret)
}

function verify(token: string, _tenant: string, secret: Secret) {
  return new Promise((resolve, reject) => {
    jwt.verify(token, secret, (err, decoded) => {
      if (err || !decoded) {
        return reject(err || { message: 'token is empty' })
      }
      // Tenant is bound by the signed JWT payload; do not reject when `tenant` header
      // disagrees (e.g. gateway defaulted BASIC_TENANT vs prod tenant id).
      return resolve(decoded)
    })
  })
}

export function getUniqueId(creationTime = Date.now().toString()) {
  return creationTime + ':' + Buffer.from(Math.random().toString()).toString('base64')
}

function encodeIfNeeded(value?: string) {
  if (value === undefined || value === null || value === '') {
    return value
  }

  try {
    const decoded = decodeURIComponent(value)
    if (encodeURIComponent(decoded) === value) {
      return value;
    }
  } catch {
    // value is not a valid encoded URI component, fall through to encode it
  }

  return encodeURIComponent(value);
}

function getCookieParameters(cookieId: string, maxAge: string, domain?: string) {
  let cookieParams: any = { maxAge, httpOnly: true, path: '/' }
  if (domain || cookieBaseDomain) {
    cookieParams.domain = domain || cookieBaseDomain
    cookieParams.sameSite = 'None'
    cookieParams.secure = true
  }

  return [cookieId, cookieParams]
}

export function setCookie(res: Response, cookieName: string, cookieId: string, maxAge?: number | string, domain?: string) {
  const [id, parameters] = getCookieParameters(cookieId, (maxAge || cookieTokenExpiration).toString(), domain)
  res.cookie(cookieName, id, parameters)
  // Clear the legacy Path=/api cookie so browsers that have it don't send it
  // in preference to the new Path=/ cookie on /api/** requests.
  if (domain || cookieBaseDomain) {
    res.clearCookie(cookieName, { path: '/api', domain: domain || cookieBaseDomain, httpOnly: true, sameSite: 'none', secure: true });
  } else {
    res.clearCookie(cookieName, { path: '/api', httpOnly: true });
  }
  return res
}

export function getSignedToken(user: any, workspace: any, tokenIdentifier: string, expiresIn = tokenExpiration) {
  const secretParams = {
    workspace: workspace ? {
      ...workspace,
      // encode workspace name that might contain special characters
      name: encodeIfNeeded(workspace.name || '')
    } : undefined,
    sub: user._id,
    tenant: user.tenant,
    username: user.username,
    email: user.email,
    phone: user.phone,
    name: encodeIfNeeded(user.name),
    fullName: encodeIfNeeded(user.fullName),
    firstName: encodeIfNeeded(user.firstName),
    lastName: encodeIfNeeded(user.lastName),
    roles: user.roles,
    profileImage: user.profileImage,
  }
  if (tokenIdentifier) {
    (secretParams as any).tokenIdentifier = tokenIdentifier
  }
  return {
    payload: secretParams,
    token: jwt.sign(secretParams, jwtSecret, { expiresIn })
  }
}


