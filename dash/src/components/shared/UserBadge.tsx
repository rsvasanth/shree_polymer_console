import { useFrappeAuth, useFrappeGetDoc } from "frappe-react-sdk"
import { Tag } from '@carbon/react'
import { Security, ShieldAlert } from "@carbon/icons-react"

export function UserBadge() {
    const { currentUser } = useFrappeAuth()
    const { data: settings } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings')

    if (!currentUser) return null

    const user = typeof currentUser === 'string'
        ? { email: currentUser, full_name: currentUser }
        : currentUser as any

    const userName = user.full_name || user.email || 'Operator'
    const isOnline = settings?.connection_status === 'Online'

    return (
        <div className="spp-row">
            <div>
                <p className="spp-kv__label">Session Active</p>
                <p className="spp-kv__value">{userName}</p>
            </div>
            <Tag type={isOnline ? 'green' : 'red'}>
                {isOnline ? <Security size={12} /> : <ShieldAlert size={12} />}
                {' '}ERP
            </Tag>
        </div>
    )
}
