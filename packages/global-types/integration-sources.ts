export enum IntegrationSourceKind {
  Qelos = 'qelos',
  OpenAI = 'openai',
  Email = 'email',
  N8n = 'n8n',
  Supabase = 'supabase',
  LinkedIn = 'linkedin',
  Http = 'http',
  ClaudeAi = 'claudeai',
  Facebook = 'facebook',
  Google = 'google',
  GitHub = 'github',
  Gemini = 'gemini',
  Sumit = 'sumit',
  PayPal = 'paypal',
  Paddle = 'paddle',
  DodoPayments = 'dodopayments',
  AWS = 'aws',
  Cloudflare = 'cloudflare',
}

export interface IIntegrationSource {
  _id?: string;
  tenant: string;
  plugin?: string;
  user: string;
  authentication: any;
  metadata: any;
  name: string;
  labels: string[];
  kind: IntegrationSourceKind;
  created: Date;
}

export enum HttpTargetOperation {
  makeRequest = 'makeRequest',
}

export enum QelosTriggerOperation {
  webhook = 'webhook',
  apiWebhook = 'apiWebhook',
  chatCompletion = 'chatCompletion',
  mcpTool = 'mcpTool',
}

export enum QelosTargetOperation {
  webhook = 'webhook',
  createBlueprintEntity = 'createBlueprintEntity',
  createUser = 'createUser',
  updateUser = 'updateUser',
  setUserRoles = 'setUserRoles',
  setWorkspaceLabels = 'setWorkspaceLabels',
  updateBlueprintEntity = 'updateBlueprintEntity',
  chatCompletion = 'chatCompletion',
}

export enum OpenAITriggerOperation {
  functionCalling = 'functionCalling'
}

export const OpenAITargetOperation = {
  chatCompletion: 'chatCompletion',
  // manage vector stores
  uploadContentToStorage: 'uploadContentToStorage',
  clearStorageFiles: 'clearStorageFiles'
} as const;

export const EmailTargetOperation = {
  sendEmail: 'sendEmail',
} as const;

export const ClaudeAITargetOperation = {
  chatCompletion: 'chatCompletion',
} as const;

export const SumitTargetOperation = {
  createCustomer: 'createCustomer',
  updateCustomer: 'updateCustomer',
  setPaymentDetails: 'setPaymentDetails',
  // Placeholder for payment methods
  listPaymentMethods: 'listPaymentMethods',
  createPaymentMethod: 'createPaymentMethod',
  getPaymentMethod: 'getPaymentMethod',
  updatePaymentMethod: 'updatePaymentMethod',
  deletePaymentMethod: 'deletePaymentMethod',
  // Placeholder for payments
  listPayments: 'listPayments',
  createPayment: 'createPayment',
  getPayment: 'getPayment',
  updatePayment: 'updatePayment',
  // Placeholder for recurring payments
  listRecurringPayments: 'listRecurringPayments',
  beginCheckoutRedirect: 'beginCheckoutRedirect',
  createRecurringPayment: 'createRecurringPayment',
  getRecurringPayment: 'getRecurringPayment',
  updateRecurringPayment: 'updateRecurringPayment',
  deleteRecurringPayment: 'deleteRecurringPayment',
}

export const PayPalTargetOperation = {
  createOrder: 'createOrder',
  captureOrder: 'captureOrder',
  refundPayment: 'refundPayment',
  createProduct: 'createProduct',
  createSubscription: 'createSubscription',
  listTransactions: 'listTransactions',
} as const;

export const PaddleTargetOperation = {
  createProduct: 'createProduct',
  listProducts: 'listProducts',
  createPrice: 'createPrice',
  listPrices: 'listPrices',
  createSubscription: 'createSubscription',
  getSubscription: 'getSubscription',
  listSubscriptions: 'listSubscriptions',
  cancelSubscription: 'cancelSubscription',
  listTransactions: 'listTransactions',
  getTransaction: 'getTransaction',
  createCustomer: 'createCustomer',
  listCustomers: 'listCustomers',
} as const;

export const DodoPaymentsTargetOperation = {
  // Payments
  createPayment: 'createPayment',
  getPayment: 'getPayment',
  listPayments: 'listPayments',
  // Subscriptions
  createSubscription: 'createSubscription',
  getSubscription: 'getSubscription',
  updateSubscription: 'updateSubscription',
  cancelSubscription: 'cancelSubscription',
  listSubscriptions: 'listSubscriptions',
  // Products
  createProduct: 'createProduct',
  getProduct: 'getProduct',
  listProducts: 'listProducts',
  // Customers
  createCustomer: 'createCustomer',
  getCustomer: 'getCustomer',
  listCustomers: 'listCustomers',
} as const;

export const AWSTargetOperation = {
  callFunction: 'callFunction',
  getFunction: 'getFunction',
  createFunction: 'createFunction',
  listFunctions: 'listFunctions',
  updateFunction: 'updateFunction',
} as const;

export const CloudflareTargetOperation = {
  callFunction: 'callFunction',
  getFunction: 'getFunction',
  createFunction: 'createFunction',
  listFunctions: 'listFunctions',
  updateFunction: 'updateFunction',
} as const;

export interface IAWSSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.AWS;
  authentication: {
    secretAccessKey: string;
  };
  metadata: {
    region: string;
    accessKeyId: string;
  };
}

export interface ICloudflareSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Cloudflare;
  authentication: {
    apiToken: string;
  };
  metadata: {
    accountId: string;
    workersDevSubdomain: string;
  };
}

export interface ILinkedInSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.LinkedIn;
  authentication: {
    clientSecret?: string;
  };
  metadata: {
    clientId: string;
    scope: string;
  };
}

export interface ISumitSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Sumit;
  authentication: {
    apiKey: string;
  };
  metadata: {
    companyId: string;
  };
}

export interface IPayPalSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.PayPal;
  authentication: {
    clientSecret: string;
  };
  metadata: {
    clientId: string;
    environment: 'sandbox' | 'live';
  };
}

export interface IPaddleSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Paddle;
  authentication: {
    apiKey: string;
  };
  metadata: {
    environment: 'sandbox' | 'live';
  };
}

export interface IDodoPaymentsSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.DodoPayments;
  authentication: {
    apiKey: string;
  };
  metadata: {
    environment: 'test' | 'live';
  };
}

export interface IQelosSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Qelos;
  authentication: {
    password: string;
  };
  metadata: {
    url: string;
    username: string;
  };
}

export interface ISupabaseSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Supabase;
  metadata: {
    url: string;
  };
}

export interface IOpenAISource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.OpenAI;
  authentication: {
    token: string;
  },
  metadata: {
    /** OpenAI organization id (optional). */
    organizationId?: string;
    /**
     * Custom base URL for OpenAI-compatible APIs. When omitted, the OpenAI client uses the default (api.openai.com).
     */
    apiUrl?: string;
    defaultModel?: string | null;
    defaultTemperature?: number;
    defaultTopP?: number;
    defaultFrequencyPenalty?: number;
    defaultPresencePenalty?: number;
    defaultMaxTokens?: number;
    defaultResponseFormat?: string;
  }
}

export interface IClaudeAiSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.ClaudeAi;
  authentication: {
    token: string;
  };
  metadata: {
    /** Custom API base URL when using a proxy or compatible endpoint. */
    apiUrl?: string;
    defaultModel?: string | null;
    initialMessages?: { role: string; content: string }[];
  };
}

export interface IGeminiSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Gemini;
  authentication: {
    token: string;
  };
  metadata: {
    /**
     * Custom API base URL when using a proxy or compatible endpoint. When omitted, the Gemini client uses the default Google endpoint.
     */
    apiUrl?: string;
    defaultModel?: string | null;
    initialMessages?: { role: string; content: string }[];
  };
}

export interface IN8nSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.N8n;
  metadata: {
    url: string;
  };
}

export interface IEmailSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Email;
  authentication: {
    password: string;
  };
  metadata: {
    username: string;
    email: string;
    pop3: string;
    smtp: string;
    senderName: string;
  };
}

export interface IFacebookSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Facebook;
  authentication: {
    clientSecret: string;
  };
  metadata: {
    clientId: string;
    scope: string;
  };
}

export interface IHttpSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Http;
  authentication: {
    securedHeaders: Record<string, string>;
  };
  metadata: {
    baseUrl: string;
    headers: Record<string, string>;
    method: string;
    query: Record<string, string>;
  };
}

export interface IGoogleSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.Google;
  authentication: {
    clientSecret: string;
  };
  metadata: {
    clientId: string;
    scope: string;
  };
}

export interface IGithubSource extends IIntegrationSource {
  _id?: string;
  kind: IntegrationSourceKind.GitHub;
  authentication: {
    clientSecret: string;
  };
  metadata: {
    clientId: string;
    scope: string;
  };
}
