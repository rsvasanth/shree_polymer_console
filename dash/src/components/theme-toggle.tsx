import { Moon, Sun } from "lucide-react"
import { IconButton } from "@/components/shared/IconButton"
import { useEffect, useState } from "react"

export function ThemeToggle() {
    const [theme, setTheme] = useState<"light" | "dark">(() => {
        if (typeof window !== 'undefined') {
            return (localStorage.getItem('theme') as "light" | "dark") || "dark"
        }
        return "dark"
    })

    useEffect(() => {
        const root = window.document.documentElement
        root.classList.remove("light", "dark")
        root.classList.add(theme)
        localStorage.setItem('theme', theme)
    }, [theme])

    const toggleTheme = () => {
        setTheme(prevTheme => prevTheme === "dark" ? "light" : "dark")
    }

    const label = theme === "dark" ? "Switch to day mode" : "Switch to night mode"

    return (
        <IconButton
            aria-label={label}
            variant="ghost"
            onClick={toggleTheme}
            className="text-white hover:bg-white/20"
            title={label}
        >
            {theme === "dark" ? (
                <Sun className="h-5 w-5" />
            ) : (
                <Moon className="h-5 w-5" />
            )}
        </IconButton>
    )
}
