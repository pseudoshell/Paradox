INSERT INTO public.connector_catalog (
  id, display_name, description, category, auth_type, default_endpoint_url,
  allowed_capabilities, default_scopes, enabled, config_version
)
VALUES
  ('airtable', 'Airtable', 'Read and write base records, search tables, and inspect schemas.', 'work', 'oauth', 'https://mcp.airtable.com/mcp', '["tools"]'::jsonb, '["data.records:read","schema.bases:read"]'::jsonb, true, 1),
  ('asana', 'Asana', 'Manage tasks, create projects, assign work, and track milestones.', 'work', 'oauth', 'https://mcp.asana.com/sse', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('cal', 'Cal.com', 'Read calendars, check availability, and schedule meetings.', 'scheduling', 'oauth', 'https://mcp.cal.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('canva', 'Canva', 'Search designs, manage folders, upload assets, and export work.', 'work', 'oauth', 'https://mcp.canva.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('cloudflare', 'Cloudflare', 'Inspect zones, manage DNS records, check traffic data, and purge cache.', 'developer', 'oauth', 'https://mcp.cloudflare.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('cryptocom', 'Crypto.com', 'Retrieve real-time market data, check coin rates, and track digital assets.', 'finance', 'oauth', 'https://mcp.crypto.com/market-data/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('github', 'GitHub', 'Read code, search files, manage repositories, and commit work.', 'developer', 'oauth', 'https://mcp.github.com/mcp', '["tools"]'::jsonb, '["repo"]'::jsonb, true, 1),
  ('godaddy', 'GoDaddy', 'Search domain availability, register domains, and manage DNS settings.', 'developer', 'oauth', 'https://api.godaddy.com/v1/domains/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('jira', 'Jira', 'Search Jira tickets, manage projects, link issues, and track sprints.', 'work', 'oauth', 'https://mcp.atlassian.com/v1/mcp/authv2', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('linear', 'Linear', 'Search issues, list teams, create tickets, and manage project workflows.', 'work', 'oauth', 'https://mcp.linear.app/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('monday', 'Monday.com', 'Manage boards, track tasks, update items, and automate workflows.', 'work', 'oauth', 'https://mcp.monday.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('neon', 'Neon', 'Manage Neon serverless Postgres projects, branches, endpoints, and databases.', 'developer', 'oauth', 'https://mcp.neon.tech/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('netlify', 'Netlify', 'Manage sites, deployments, environment configuration, and web projects.', 'developer', 'oauth', 'https://netlify-mcp.netlify.app/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('notion', 'Notion', 'Search and sync workspace pages, databases, and lists.', 'work', 'oauth', 'https://mcp.notion.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('parallel', 'Parallel Search', 'Execute high-performance web searches and aggregate results.', 'search', 'oauth', 'https://search.parallel.ai/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('supabase', 'Supabase', 'Manage Supabase projects, databases, storage, and edge functions.', 'developer', 'oauth', 'https://mcp.supabase.com/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('swiggy_dineout', 'Swiggy Dineout', 'Find restaurants, reserve tables, and book dining experiences.', 'commerce', 'oauth', 'https://mcp.swiggy.com/dineout', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('swiggy_food', 'Swiggy Food', 'Search menus, order food, and manage a cart.', 'commerce', 'oauth', 'https://mcp.swiggy.com/food', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('swiggy_instamart', 'Swiggy Instamart', 'Order groceries, fresh food, and household essentials.', 'commerce', 'oauth', 'https://mcp.swiggy.com/im', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('vercel', 'Vercel', 'Deploy projects, manage domains, list deployments, and trigger builds.', 'developer', 'oauth', 'https://mcp.vercel.com', '["tools"]'::jsonb, '[]'::jsonb, true, 1),
  ('yahoofinance', 'Yahoo Finance', 'Query quotes, ticker details, historical prices, and financial news.', 'finance', 'oauth', 'https://gateway.mcpservers.org/yahoo-finance/mcp', '["tools"]'::jsonb, '[]'::jsonb, true, 1)
ON CONFLICT (id) DO NOTHING;
