import { defineConfig } from 'vitepress'
import llmstxt, { copyOrDownloadAsMarkdownButtons } from 'vitepress-plugin-llms'

export default defineConfig({
  title: 'Qelos',
  description: 'Build AI Agents & SaaS Applications With Visual Builders',
  outDir: '../dist',
  lastUpdated: true,
  cleanUrls: true,
  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/qelos-icon.png' }],
    ['meta', { name: 'theme-color', content: '#2563eb' }],
    ['meta', { name: 'og:type', content: 'website' }],
    ['meta', { name: 'og:title', content: 'Qelos Documentation' }],
    ['meta', { name: 'og:description', content: 'Build AI Agents & SaaS Applications With Visual Builders' }],
  ],
  vite: {
    plugins: [
      llmstxt({
        title: 'Qelos',
        description: 'AI-First Application Layer Gateway — build AI Agents & SaaS Applications With Visual Builders',
        ignoreFiles: [
          'public/**',
        ],
      }),
    ],
  },
  markdown: {
    config(md) {
      md.use(copyOrDownloadAsMarkdownButtons)
    },
  },
  themeConfig: {
    siteTitle: false,
    logo: '/qelos-hq.png',
    nav: [
      { text: 'Guide', link: '/getting-started/intro' },
      { text: 'Tutorials', link: '/tutorials/' },
      { text: 'SDK', link: '/sdk/sdk' },
      { text: 'API', link: '/api/api' },
      { text: 'CLI', link: '/cli/' },
      { text: 'Plugins', link: '/plugins/create' },
      { text: 'Integrators', link: '/integrators/' },
      { text: 'Testing', link: '/testing/' },
      { text: 'MCP', link: '/mcp/' },
      { text: 'Deployment', link: '/deployment/' },
    ],
    socialLinks: [
      { icon: 'discord', link: 'https://discord.gg/8D6TMdzZYJ', ariaLabel: 'Discord Server' },
      { icon: 'github', link: 'https://github.com/qelos-io/qelos', ariaLabel: 'GitHub Repository' }, 
    ],
    search: {
      provider: 'local'
    },
    footer: {
      message: 'Build SaaS Products Without Limits.',
      copyright: 'Copyright © 2025-present Qelos'
    },
    sidebar: [
      {
        text: 'TUTORIALS',
        items: [
          { text: 'Overview', link: '/tutorials/' },
          { text: 'Create an App & Add OpenAI Token', link: '/tutorials/create-app-openai-token' },
          { text: 'Configure Your First AI Agent', link: '/tutorials/configure-first-ai-agent' },
          { text: 'Build an Agentic Todo Machine', link: '/tutorials/agentic-todo-machine' },
        ]
      },
      {
        text: 'GETTING STARTED',
        items: [
          { text: 'Intro to Qelos', link: '/getting-started/intro' },
          { text: 'Getting Started as an Integrator', link: '/getting-started/integrators' },
          { text: 'Installation', link: '/getting-started/installation' },
          { text: 'Design Products Faster', link: '/getting-started/design-products-faster' },
          { text: 'Quick Reference', link: '/getting-started/quick-reference' },
          { text: 'Create your first plugin', link: '/getting-started/create-your-first-plugin' },
          { text: 'Create Blueprints', link: '/getting-started/create-blueprints' },
          { text: 'Admin Architecture', link: '/getting-started/admin-architecture' },
          { text: 'Design Settings', link: '/getting-started/design-settings' },
          {
            text: 'Deployment',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/deployment/' },
              { text: 'Quick Start', link: '/deployment/quick-start' },
              { text: 'GitHub Fork Setup', link: '/deployment/github-fork-setup' },
              { text: 'Kubernetes Cluster Management', link: '/deployment/kubernetes-cluster-management' },
              { text: 'Chart Structure', link: '/deployment/chart-structure' },
              { text: 'Configuration', link: '/deployment/configuration' },
              { text: 'Deployment Process', link: '/deployment/deployment-process' },
              { text: 'Production Guide', link: '/deployment/production-guide' },
              { text: 'Troubleshooting', link: '/deployment/troubleshooting' }
            ]
          },
        ]
      },
      {
        text: 'DESIGN',
        collapsed: true,
        items: [
          { text: 'Design System Overview', link: '/getting-started/design-system' },
          { text: 'Header & Navigation', link: '/getting-started/header-navigation-customization' },
          { text: 'Component Guide', link: '/getting-started/component-guide' },
          { text: 'Components & Scripts', link: '/getting-started/components-and-scripts' },
          {
            text: 'Components',
            collapsed: true,
            items: [
              { text: 'AI Components', link: '/getting-started/components/ai-components' },
              { text: 'Data Components', link: '/getting-started/components/data-components' },
              { text: 'Form Components', link: '/getting-started/components/form-components' },
              { text: 'Display Components', link: '/getting-started/components/display-components' },
              { text: 'Layout Components', link: '/getting-started/components/layout-components' },
              { text: 'Navigation Components', link: '/getting-started/components/navigation-components' },
              { text: 'Feedback Components', link: '/getting-started/components/feedback-components' }
            ]
          }
        ]
      },
      {
        text: 'AUTH',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/auth/' },
          { text: 'Email & Password', link: '/auth/email-password' },
          { text: 'Social Authentication', link: '/auth/social-auth' },
          { text: 'MCP OAuth (Integrator Apps)', link: '/auth/mcp-oauth-integrators' },
          { text: 'Cookie Token Lifecycle', link: '/auth/cookie-tokens' },
          { text: 'API Token Management', link: '/auth/api-tokens' },
          { text: 'Permissions & Roles', link: '/auth/permissions-roles' },
          { text: 'Workspace-Scoped Auth', link: '/auth/workspaces' },
          { text: 'Security Best Practices', link: '/auth/security' },
        ]
      },
      {
        text: 'PAYMENTS',
        collapsed: true,
        items: [
          { text: 'Introduction', link: '/payments/' },
          { text: 'Plans', link: '/payments/plans' },
          { text: 'Subscriptions', link: '/payments/subscriptions' },
          { text: 'Invoices', link: '/payments/invoices' },
          { text: 'Coupons', link: '/payments/coupons' },
          { text: 'Checkout', link: '/payments/checkout' },
          { text: 'Platform Events', link: '/payments/events' },
          { text: 'Troubleshooting', link: '/payments/troubleshooting' },
          { text: 'Configuration', link: '/payments/configuration' },
          { text: 'Sumit', link: '/payments/sumit' },
          { text: 'Paddle', link: '/payments/paddle' },
        ]
      },
      {
        text: 'INTEGRATIONS',
        collapsed: true,
        items: [
          { text: 'Trigger, Data Manipulation & Target Pipeline', link: '/integrations/pipeline' },
          { text: 'Connection Status Checks', link: '/integrations/status-check' },
        ]
      },
      {
        text: 'SDK',
        collapsed: true,
        items: [
          { text: 'Introduction to the SDK', link: '/sdk/sdk' },
          { text: 'Installation', link: '/sdk/installation' },
          { text: 'SDK Reference', link: '/sdk/sdk_reference' },
          { text: 'Authentication', link: '/sdk/authentication' },
          { text: 'Token Refresh Functionality', link: '/sdk/token_refresh' },
          { text: 'Error Handling Guide', link: '/sdk/error_handling' },
          { text: 'TypeScript Types Reference', link: '/sdk/typescript_types' },
          { text: 'Troubleshooting', link: '/sdk/troubleshooting' },
          { text: 'Basic Usage', link: '/sdk/basic_usage' },
          { text: 'Blueprints Operations', link: '/sdk/blueprints_operations' },
          { text: 'Lambda/Serverless Operations', link: '/sdk/lambdas' },
          { text: 'Managing Configurations', link: '/sdk/managing_configurations' },
          { text: 'Managing Layouts', link: '/sdk/managing_layouts' },
          { text: 'Managing Plugins', link: '/sdk/managing_plugins' },
          { text: 'Managing Users', link: '/sdk/managing_users' },
          { text: 'Managing Workspaces', link: '/sdk/managing_workspaces' },
          { text: 'Managing Blocks', link: '/sdk/managing_blocks' },
          { text: 'Managing Scripts & Components', link: '/sdk/managing_scripts' },
          { text: 'Managing Invites', link: '/sdk/managing_invites' },
          { text: 'Payments', link: '/sdk/payments' },
          { text: 'AI SDK Structure', link: '/sdk/ai_sdk_structure' },
          { text: 'AI Operations', link: '/sdk/ai_operations' },
          {
            text: 'Tutorials',
            collapsed: true,
            items: [
              { text: 'Authentication Flow', link: '/sdk/tutorials/authentication_flow' }
            ]
          }
        ]
      },
      {
        text: 'API',
        collapsed: true,
        items: [
          { text: 'Gateway endpoint reference', link: '/api/gateway-endpoint-reference' },
          { text: 'API Reference', link: '/api/api' },
          { text: 'Authentication', link: '/api/authentication' },
          { text: 'Workspaces', link: '/api/workspaces' },
          { text: 'Invites', link: '/api/invites' },
          { text: 'Blueprints', link: '/api/blueprints' },
          { text: 'Blueprint Entities', link: '/api/blueprint-entities' },
          { text: 'Blocks', link: '/api/blocks' },
          { text: 'Scripts & Components', link: '/api/scripts' },
          { text: 'Configurations', link: '/api/configurations' },
          { text: 'Events Ingestion', link: '/api/events-ingestion' },
          { text: 'Events Stream (SSE)', link: '/api/events-stream' },
          { text: 'Webhooks / Lambdas', link: '/api/webhooks' },
          { text: 'Payments', link: '/api/payments' },
          {
            text: 'AI',
            collapsed: true,
            items: [
              { text: 'AI Threads', link: '/api/ai-threads' },
              { text: 'AI Chat', link: '/api/ai-chat' },
              { text: 'AI RAG', link: '/api/ai-rag' },
            ]
          }
        ]
      },
      {
        text: 'CLI',
        collapsed: true,
        items: [
          { text: 'Introduction', link: '/cli/' },
          { text: 'Create Command', link: '/cli/create' },
          { text: 'Pull Command', link: '/cli/pull' },
          { text: 'Push Command', link: '/cli/push' },
          { text: 'Generate Rules Command', link: '/cli/generate' },
          { text: 'Generate Blueprints', link: '/cli/blueprints' },
          { text: 'Build Blueprint Interfaces', link: '/cli/interfaces' },
          { text: 'Dump Command', link: '/cli/dump' },
          { text: 'Mock Command', link: '/cli/mock' },
          { text: 'Restore Command', link: '/cli/restore' },
          { text: 'SDK Command', link: '/cli/sdk' },
          { text: 'Agent Command', link: '/cli/agent' },
          { text: 'Agent Tools (clientTools)', link: '/cli/agent-tools' },
          { text: 'Global Environments', link: '/cli/global' },
          { text: 'Connections Command', link: '/cli/connections' },
          { text: 'Log Command', link: '/cli/log' }
        ]
      },
      {
        text: 'INTEGRATORS',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/integrators/' },
          { text: 'Local Development (No Tenant)', link: '/testing/local-development' },
          { text: 'Troubleshooting', link: '/integrators/troubleshooting' },
          { text: 'Express', link: '/integrators/express' },
          { text: 'Next.js', link: '/integrators/next' },
          { text: 'Nuxt', link: '/integrators/nuxt' },
          { text: 'Fastify', link: '/integrators/fastify' },
          { text: 'NestJS', link: '/integrators/nest' },
          { text: 'FastAPI', link: '/integrators/fastapi' },
        ]
      },
      {
        text: 'TESTING',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/testing/' },
          { text: 'Develop Locally (No Tenant)', link: '/testing/local-development' },
          { text: 'Unit Testing (Mock SDK)', link: '/testing/unit-testing' },
          { text: 'Testing an App (HTTP)', link: '/testing/app-testing' },
          { text: 'Record & Replay', link: '/testing/record-replay' },
          { text: 'Mock CLI', link: '/cli/mock' },
        ]
      },
      {
        text: 'MCP',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/mcp/' },
          { text: 'Configuration', link: '/mcp/configuration' },
          { text: 'Permitted tools', link: '/mcp/tools' },
          { text: 'Client setup', link: '/mcp/clients' },
          { text: 'Examples & ideas', link: '/mcp/examples' },
        ]
      },
      {
        text: 'PLUGIN-PLAY',
        collapsed: true,
        items: [
          { text: 'Create a Plugin Page', link: '/plugins/create-page' },
          { text: 'Create a Plugin', link: '/plugins/create' },
          { text: 'Quick Plugin Page Creator', link: '/plugins/quick-create-page' },
          { text: 'Edit Mode - Plugin Page Editor', link: '/plugins/plugin-page-editor' },
          { text: 'Plugin Lifecycle', link: '/plugins/lifecycle' },
          { text: 'Deploy your Plugin', link: '/plugins/deploy' },
          { text: 'Hooks and Events', link: '/plugins/hooks' },
          { text: 'Proxy Workflow', link: '/plugins/proxy-workflow' },
          { text: 'API Proxy', link: '/plugins/api-proxy' },
          { text: 'Micro-Frontend', link: '/plugins/micro-frontend' },
          { text: 'Pre-Designed Frontends', link: '/plugins/pre-designed-frontends' },
        ]
      },
      {
        text: 'WEB-SDK',
        collapsed: true,
        items: [
          { text: 'Cross-Domain Authorization', link: '/mfe/cross-domain-authorization' },
        ]
      },
      {
        text: 'PRE-DESIGNED FRONTENDS',
        collapsed: false,
        items: [
          { text: 'Blocks List', link: '/pre-designed-frontends/blocks-list' },
          { text: 'Rows List', link: '/pre-designed-frontends/rows-list' },
          { text: 'Plain', link: '/pre-designed-frontends/plain' },
          {
            text: '🌟 Template Ecosystem',
            collapsed: false,
            items: [
              { text: '📡 PubSub Events', link: '/pre-designed-frontends/pubsub-events' },
              { text: '🧩 Components', link: '/pre-designed-frontends/components/' }
            ]
          }
        ]
      }
    ]
  }
})




