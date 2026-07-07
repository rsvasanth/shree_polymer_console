import { LoginForm } from "@/components/login-form"
import { Tile, Stack } from "@carbon/react"
import { Industry } from "@carbon/icons-react"

export function LoginPage() {
    return (
        <div className="spp-centered-page">
            <Tile>
                <Stack gap={6}>
                    <div className="spp-row">
                        <Industry size={20} />
                        <span className="spp-section-title">MES Console</span>
                    </div>
                    <LoginForm />
                </Stack>
            </Tile>
        </div>
    )
}
