import { Response } from 'express';
import * as ProviderAdapter from '../services/provider-adapter';

const STATUS: Record<string, number> = {
  PAYMENT_NOT_FOUND: 404,
  UNSUPPORTED_PROVIDER: 400,
  INTEGRATION_TARGET_FAILED: 502,
};

function sendError(res: Response, error: any) {
  res.status(STATUS[error?.code] || error?.status || 500)
    .json({ code: error?.code, message: error?.message || 'payment lookup failed' })
    .end();
}

const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

export async function getProviderPayment(req, res: Response) {
  const { paymentId } = req.params;
  if (!/^\d{1,18}$/.test(paymentId)) {
    res.status(400).json({ message: 'paymentId must be a number' }).end();
    return;
  }
  try {
    res.status(200).json(await ProviderAdapter.getProviderPayment(req.headers.tenant, paymentId)).end();
  } catch (error) {
    sendError(res, error);
  }
}

export async function listProviderPayments(req, res: Response) {
  const { from, to } = req.query;
  const startIndex = Number(req.query.startIndex || 0);
  if (!isDate(from) || !isDate(to) || !Number.isInteger(startIndex) || startIndex < 0) {
    res.status(400).json({ message: 'from and to dates are required, and startIndex must not be negative' }).end();
    return;
  }
  try {
    res.status(200).json(await ProviderAdapter.listProviderPayments(req.headers.tenant, { from, to, startIndex })).end();
  } catch (error) {
    sendError(res, error);
  }
}
