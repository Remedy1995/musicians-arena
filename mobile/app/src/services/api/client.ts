import { Platform } from "react-native";

import { apiConfig } from "../../config/api";

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  token?: string;
  body?: unknown;
  isMultipart?: boolean;
};

const REQUEST_TIMEOUT_MS = 15_000;

function getNetworkErrorMessage(error: unknown) {
  if (error instanceof Error && error.name === "AbortError") {
    return "The connection took too long. Check your internet and try again.";
  }

  return "We couldn't reach Musician's Arena. Check your internet connection and try again.";
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

function notifyUnauthorized() {
  unauthorizedHandler?.();
}

function extractErrorMessage(payload: unknown): string {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (!payload || typeof payload !== "object") {
    return "Request failed.";
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.detail === "string" && record.detail.trim()) {
    return record.detail;
  }

  if (Array.isArray(record.non_field_errors) && typeof record.non_field_errors[0] === "string") {
    return record.non_field_errors[0];
  }

  for (const [field, value] of Object.entries(record)) {
    if (Array.isArray(value) && typeof value[0] === "string") {
      return formatFieldError(field, value[0]);
    }
    if (typeof value === "string" && value.trim()) {
      return formatFieldError(field, value);
    }
  }

  if (typeof record.message === "string" && record.message.trim()) {
    return record.message;
  }

  return "Request failed.";
}

function formatFieldError(field: string, message: string): string {
  const label = field
    .replaceAll("_", " ")
    .replace(/\bid\b/gi, "ID")
    .replace(/\b\w/g, (character) => character.toUpperCase());

  if (message === "This field is required.") {
    return `${label} is required.`;
  }

  return `${label}: ${message}`;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.token ? { Authorization: `Token ${options.token}` } : {}),
  };

  if (!options.isMultipart) {
    headers["Content-Type"] = "application/json";
  }

  if (options.isMultipart && Platform.OS !== "web" && options.body instanceof FormData) {
    return apiMultipartRequest<T>(`${apiConfig.baseUrl}${path}`, options.method ?? "POST", headers, options.body);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;

  try {
    response = await fetch(`${apiConfig.baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      signal: controller.signal,
      ...(options.body
        ? {
            body: options.isMultipart ? (options.body as FormData) : JSON.stringify(options.body),
          }
        : {}),
    });
  } catch (caught) {
    throw new ApiError(getNetworkErrorMessage(caught), 0);
  } finally {
    clearTimeout(timeout);
  }

  const isJson = response.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401 && options.token) {
      notifyUnauthorized();
    }
    const message = extractErrorMessage(payload);
    throw new ApiError(message, response.status);
  }

  return payload as T;
}

function apiMultipartRequest<T>(
  url: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  headers: Record<string, string>,
  body: FormData,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, url);
    request.timeout = REQUEST_TIMEOUT_MS;

    Object.entries(headers).forEach(([key, value]) => {
      request.setRequestHeader(key, value);
    });

    request.onload = () => {
      const contentType = request.getResponseHeader("content-type") || "";
      const responseText = request.responseText || "";
      const payload = contentType.includes("application/json") && responseText ? JSON.parse(responseText) : null;

      if (request.status >= 200 && request.status < 300) {
        resolve(payload as T);
        return;
      }

      if (request.status === 401 && headers.Authorization) {
        notifyUnauthorized();
      }

      const message = extractErrorMessage(payload);
      reject(new ApiError(message, request.status));
    };

    request.onerror = () => {
      reject(new ApiError("We couldn't reach Musician's Arena. Check your internet connection and try again.", 0));
    };

    request.ontimeout = () => {
      reject(new ApiError("The connection took too long. Check your internet and try again.", 0));
    };

    request.send(body);
  });
}
