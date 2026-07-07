import { cn } from "@/lib/utils"
import { Button, TextInput, PasswordInput, InlineNotification, Form } from "@carbon/react"
import { Security } from "@carbon/icons-react"
import { useState } from "react"
import { useFrappeAuth } from "frappe-react-sdk"

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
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
    <Form className={cn("flex flex-col gap-6", className)} onSubmit={handleSubmit} {...props}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-1 text-center">
          <h1 className="text-2xl font-bold">Shree Polymer Console</h1>
          <p className="text-muted-foreground text-sm text-balance">
            Enter your credentials to access the MES Console
          </p>
        </div>

        {error && (
          <InlineNotification
            kind="error"
            title="Login failed"
            subtitle={error}
            hideCloseButton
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

        <Button type="submit" disabled={loading} kind="primary" className="w-full">
          {loading ? "Signing in..." : "Sign In"}
        </Button>

        <div className="relative my-2">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">Or continue with</span>
          </div>
        </div>

        <Button
          kind="tertiary"
          type="button"
          className="w-full gap-2 font-bold"
          renderIcon={Security}
          onClick={() => {
            // Use our custom initiation endpoint to get the correct OAuth authorize URL
            window.location.href = "/api/method/shree_polymer_console.shree_polymer_console.oauth_client.initiate_frappe_login?redirect_to=/dash"
          }}
        >
          Login with Frappe
        </Button>
      </div>
    </Form>
  )
}
