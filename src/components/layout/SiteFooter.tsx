import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";
import { NAV_ITEMS } from "./SiteHeader";

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;
const CREDIT_LINK = "underline underline-offset-2 hover:text-foreground";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t bg-card">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm space-y-3">
          <Logo />
          <p className="text-sm text-muted-foreground">
            Built on the National Digital Alphanumeric Postcode API.
          </p>
          <p className="text-sm text-muted-foreground">
            Adrex is a product of Justbeth International Limited.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Footer">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="text-muted-foreground hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="border-t bg-muted">
        <div className="mx-auto max-w-7xl space-y-1 px-4 py-3 text-xs text-muted-foreground sm:px-6">
          <p>© {new Date().getFullYear()} Justbeth International Limited. All rights reserved.</p>
          <p>
            Postcode data outside Nigeria from{" "}
            <a href="https://www.geonames.org" {...EXTERNAL} className={CREDIT_LINK}>
              GeoNames
            </a>
            , licensed under{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              {...EXTERNAL}
              className={CREDIT_LINK}
            >
              CC BY 4.0
            </a>
            , adapted by Adrex. Address lookups use data ©{" "}
            <a href="https://www.openstreetmap.org/copyright" {...EXTERNAL} className={CREDIT_LINK}>
              OpenStreetMap contributors
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
