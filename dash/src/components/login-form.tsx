import { Button, TextInput, PasswordInput, InlineNotification, Form, Stack } from "@carbon/react"
import { Security } from "@carbon/icons-react"
import { useState } from "react"
import { useFrappeAuth } from "frappe-react-sdk"

export function LoginForm(props: React.ComponentProps<"form">) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const { login } = useFrappeAuth()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)

    try {
      await login({ username, password })
      // Login successful - FrappeProvider will trigger re-render
      window.location.reload()
    } catch (err: any) {
      setError(err.message || "Invalid credentials. Please try again.")
      setLoading(false)
    }
  }

  return (
    <Form {...props} onSubmit={handleSubmit}>
      <Stack gap={5}>
        <Stack gap={2}>
          <h1 className="spp-section-title">Shree Polymer Console</h1>
          <p className="spp-text-secondary">
            Enter your credentials to access the MES Console
          </p>
        </Stack>

        {error && (
          <InlineNotification
            kind="error"
            title="Login failed"
            subtitle={error}
            hideCloseButton
            lowContrast
          />
        )}

        <TextInput
          id="username"
          labelText="Username"
          type="text"
          placeholder="operator"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          disabled={loading}
        />

        <PasswordInput
          id="password"
          labelText="Password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={loading}
          showPasswordLabel="Show password"
          hidePasswordLabel="Hide password"
        />

        <Button className="spp-button-fluid" type="submit" disabled={loading} kind="primary">
          {loading ? "Signing in..." : "Sign In"}
        </Button>

        <Button
          className="spp-button-fluid"
          kind="tertiary"
          type="button"
          renderIcon={Security}
          onClick={() => {
            // Use our custom initiation endpoint to get the correct OAuth authorize URL
            window.location.href = "/api/method/shree_polymer_console.shree_polymer_console.oauth_client.initiate_frappe_login?redirect_to=/dash"
          }}
        >
          Login with Frappe
        </Button>
      </Stack>
    </Form>
  )
}
