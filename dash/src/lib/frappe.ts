function getCookie(name: string): string {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(';').shift() || '';
  return '';
}

function getCsrfToken(): string {
  // @ts-ignore
  return window.csrf_token || (window as any).frappe?.csrf_token || getCookie('frappe_csrftoken') || '';
}

export const frappe = {
  async call(method: string, args: Record<string, any> = {}): Promise<any> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers['X-Frappe-CSRF-Token'] = csrfToken;
    }

    const response = await fetch(`/api/method/${method}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    });

    if (!response.ok) {
      const errorText = await response.text();
      let errorJson;
      try {
        errorJson = JSON.parse(errorText);
      } catch {
        // Not JSON
      }
      throw new Error(errorJson?._server_messages || errorJson?.message || `HTTP error! status: ${response.status}`);
    }

    return await response.json();
  },

  db: {
    async get_value(doctype: string, filters: any, fieldname: any): Promise<any> {
      return frappe.call('frappe.client.get_value', {
        doctype,
        filters: typeof filters === 'object' ? JSON.stringify(filters) : filters,
        fieldname: typeof fieldname === 'object' ? JSON.stringify(fieldname) : fieldname,
      });
    }
  }
};
