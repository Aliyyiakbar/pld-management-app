import React from 'react';
import './PageHeader.css';

// Holberton-style crimson banner header: rounded gradient strip with an
// icon tile, bold title and muted subtitle. Used at the top of every page.
export default function PageHeader({ icon: Icon, title, subtitle, children }) {
    return (
        <div className="page-banner">
            <div className="page-banner-inner">
                {Icon && (
                    <div className="page-banner-icon">
                        <Icon size={26} color="#fff" />
                    </div>
                )}
                <div className="page-banner-text">
                    <h1 className="page-banner-title">{title}</h1>
                    {subtitle && <p className="page-banner-subtitle">{subtitle}</p>}
                </div>
                {children && <div className="page-banner-actions">{children}</div>}
            </div>
        </div>
    );
}
