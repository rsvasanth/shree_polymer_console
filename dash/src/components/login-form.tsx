import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ShieldCheck } from "lucide-react"
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
    <form className={cn("flex flex-col gap-6", className)} onSubmit={handleSubmit} {...props}>
      <FieldGroup>
        <div className="flex flex-col items-center gap-1 text-center">
          <h1 className="text-2xl font-bold">Shree Polymer Console</h1>
          <p className="text-muted-foreground text-sm text-balance">
            Enter your credentials to access the MES Console
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <Field>
          <FieldLabel htmlFor="username">Username</FieldLabel>
          <Input
            id="username"
            type="text"
            placeholder="operator"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={loading}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
          />
        </Field>

        <Field>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "Signing in..." : "Sign In"}
          </Button>
        </Field>

        <div className="relative my-2">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">Or continue with</span>
          </div>
        </div>

        <Button
          variant="outline"
          type="button"
          className="w-full gap-2 font-bold"
          onClick={() => {
            // Use our custom initiation endpoint to get the correct OAuth authorize URL
            window.location.href = "/api/method/shree_polymer_console.shree_polymer_console.oauth_client.initiate_frappe_login?redirect_to=/dash"
          }}
        >
          <ShieldCheck className="h-4 w-4 text-[#2184c7]" />
          Login with Frappe
        </Button>
      </FieldGroup>
    </form>
  )
}
