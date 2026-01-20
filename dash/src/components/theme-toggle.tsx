import { Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useEffect, useState } from "react"

export function ThemeToggle() {
    const [theme, setTheme] = useState<"light" | "dark">(() => {
        // Initialize from localStorage or default to dark
        if (typeof window !== 'undefined') {
            return (localStorage.getItem('theme') as "light" | "dark") || "dark"
        }
        return "dark"
    })

    useEffect(() => {
        const root = window.document.documentElement

        // Remove both classes first
        root.classList.remove("light", "dark")

        // Add the current theme
        root.classList.add(theme)

        // Persist to localStorage
        localStorage.setItem('theme', theme)
    }, [theme])

    const toggleTheme = () => {
        setTheme(prevTheme => prevTheme === "dark" ? "light" : "dark")
    }

    return (
        <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className="text-white hover:bg-white/20"
            title={theme === "dark" ? "Switch to Day Mode" : "Switch to Night Mode"}
        >
            {theme === "dark" ? (
                <Sun className="h-5 w-5" />
            ) : (
                <Moon className="h-5 w-5" />
            )}
        </Button>
    )
}
