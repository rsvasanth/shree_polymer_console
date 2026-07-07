import React, { useState } from 'react';
import { Modal, CodeSnippet } from '@carbon/react';

interface PayloadPreviewProps {
    payload: any;
    onClose: () => void;
}

export const PayloadPreview = ({ payload, onClose }: PayloadPreviewProps) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <Modal
            open
            size="lg"
            modalHeading="Full Payload Preview"
            modalLabel="Developer Transaction Inspection"
            onRequestClose={onClose}
            primaryButtonText="Close"
            onRequestSubmit={onClose}
            secondaryButtonText={copied ? 'Copied!' : 'Copy JSON'}
            onSecondarySubmit={handleCopy}
        >
            <CodeSnippet type="multi" hideCopyButton wrapText>
                {JSON.stringify(payload, null, 2)}
            </CodeSnippet>
        </Modal>
    );
};
