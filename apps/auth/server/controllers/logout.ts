import { Response } from "express";
import { AuthRequest } from "../../types";
import { deleteToken, getCookieTokenName, getCookieTokenValue } from '../services/users';
import {getRequestHost} from '../services/req-host';
const { setCookie } = require("../services/tokens");

function removeToken(
  tenant: string,
  userId: string,
  authType: string,
  token: string
) {
  deleteToken(tenant, userId, authType, token, authType === "oauth").catch(
    Promise.resolve
  );
}

export async function logout(req: AuthRequest, res: Response) {
  const tenant = (req.headers.tenant = (req.headers.tenant as string) || "0");
  const userId = req.userPayload.sub;
  const cookieToken = getCookieTokenValue(req);

  let token, authType;
  if (cookieToken) {
    token = cookieToken;
    authType = "cookie";
    const cookieName = getCookieTokenName(tenant);
    const host = getRequestHost(req);
    setCookie(res, cookieName, "", -1, host);
    // Also clear the legacy Path=/api cookie for users who logged in before the
    // path was changed from /api to / — without this the browser keeps the old
    // cookie and the user appears still logged in after logout.
    res.clearCookie(cookieName, { path: '/api', domain: host, httpOnly: true, sameSite: 'none', secure: true });
  } else {
    token = req.headers.authorization?.split(" ")[1] ?? "";
    authType = "oauth";
  }
  removeToken(tenant, userId, authType, token);
  res.status(200).end();
}
