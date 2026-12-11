import { QueryClient, QueryFunction } from "@tanstack/react-query";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export async function apiRequest(
  methodOrUrl: string,
  urlOrBody?: string | any,
  body?: any
): Promise<any> {
  let method: string;
  let url: string;
  let requestBody: any;

  if (HTTP_METHODS.has(methodOrUrl.toUpperCase()) && typeof urlOrBody === "string") {
    // apiRequest('POST', '/api/path', body)
    method = methodOrUrl.toUpperCase();
    url = urlOrBody;
    requestBody = body;
  } else {
    // apiRequest('/api/path', { method: 'POST', body: ... })
    method = (urlOrBody as any)?.method || "GET";
    url = methodOrUrl;
    requestBody = (urlOrBody as any)?.body;
    
    // Support JSON stringified body or object
    if (typeof requestBody === "string") {
      try {
        requestBody = JSON.parse(requestBody);
      } catch (e) {
        // Keep as string if not JSON
      }
    }
  }

  const options: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
  };

  if (requestBody !== undefined) {
    options.body = typeof requestBody === "string" ? requestBody : JSON.stringify(requestBody);
  }

  const res = await fetch(url, options);

  await throwIfResNotOk(res);

  // Handle empty responses
  const text = await res.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
