import { Loader2, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocateButton } from "@/components/LocateButton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COUNTRY_RULES, cleanPostcode, getCountryRule, isValidShape } from "@/lib/postcodes";
import { isValidPostcodeFormat } from "@/services/postcodeService";
import type { AddressInput } from "@/services/types";
import type { SamplePostcode } from "@/services/mockData";
import { SamplePicker } from "./SamplePicker";

export interface CheckoutValues extends AddressInput {
  /** Two-letter country code. "NG" checks NIPOST live; the others use the bundled postcode data. */
  country: string;
  fullName: string;
  phone: string;
  postcode: string;
}

/** Nigeria first (the default), then the other countries A to Z. */
const COUNTRY_OPTIONS = [
  { code: "NG", name: "Nigeria" },
  ...Object.values(COUNTRY_RULES)
    .map((r) => ({ code: r.code, name: r.name }))
    .sort((a, b) => a.name.localeCompare(b.name)),
];

const EMPTY: CheckoutValues = {
  country: "NG",
  fullName: "",
  phone: "",
  street: "",
  area: "",
  city: "",
  state: "",
  postcode: "",
};

export function CheckoutForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (values: CheckoutValues) => void;
}) {
  const [values, setValues] = useState<CheckoutValues>(EMPTY);
  const [postcodeError, setPostcodeError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string>();

  const isNigeria = values.country === "NG";
  const rule = getCountryRule(values.country);

  const changeCountry = (code: string) => {
    setValues((v) => ({ ...v, country: code, postcode: "" }));
    setPostcodeError(null);
    setPicked(undefined);
  };

  const set = (key: keyof CheckoutValues) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    if (key === "postcode") setPostcodeError(null);
  };

  const pick = (s: SamplePostcode) => {
    setPicked(s.postcode);
    setPostcodeError(null);
    setValues({
      country: "NG",
      fullName: "Adaeze Okafor",
      phone: "0803 555 0142",
      postcode: s.postcode,
      ...s.address,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!values.postcode.trim()) return setPostcodeError("Enter a postcode.");
    if (isNigeria) {
      if (!isValidPostcodeFormat(values.postcode)) {
        return setPostcodeError("Use the 11-character NIPOST format, e.g. FC 02 A09 DB 09.");
      }
    } else if (!rule || !isValidShape(rule.code, cleanPostcode(rule.code, values.postcode))) {
      return setPostcodeError(
        rule
          ? `Use the ${rule.name} format, e.g. ${rule.example}.`
          : "We don't check postcodes for that country yet.",
      );
    }
    onSubmit(values);
  };

  return (
    <Card>
      <CardContent className="space-y-6 p-6 sm:p-8">
        {isNigeria && <SamplePicker selected={picked} onPick={pick} />}

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="fullName" label="Full name">
              <Input
                id="fullName"
                value={values.fullName}
                onChange={set("fullName")}
                autoComplete="name"
                required
              />
            </Field>
            <Field id="phone" label="Phone number">
              <Input
                id="phone"
                value={values.phone}
                onChange={set("phone")}
                autoComplete="tel"
                inputMode="tel"
              />
            </Field>
          </div>

          <Field id="country" label="Country">
            <Select value={values.country} onValueChange={changeCountry}>
              <SelectTrigger id="country">
                <SelectValue placeholder="Choose a country" />
              </SelectTrigger>
              <SelectContent>
                {COUNTRY_OPTIONS.map((o) => (
                  <SelectItem key={o.code} value={o.code}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="postcode" label="Postcode" error={postcodeError}>
            <Input
              id="postcode"
              value={values.postcode}
              onChange={set("postcode")}
              placeholder={isNigeria ? "FC 02 A09 DB 09" : (rule?.example ?? "")}
              className="font-mono uppercase tracking-wider"
              aria-invalid={!!postcodeError}
              aria-describedby={postcodeError ? "postcode-error" : undefined}
              maxLength={15}
            />
            {isNigeria && (
              <LocateButton onFound={(place) => setValues((v) => ({ ...v, ...place }))} />
            )}
          </Field>

          <Field id="street" label="Street address">
            <Input
              id="street"
              value={values.street}
              onChange={set("street")}
              autoComplete="address-line1"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="area" label={isNigeria ? "Area / estate" : "Area / district (optional)"}>
              <Input id="area" value={values.area} onChange={set("area")} />
            </Field>
            <Field id="city" label="City">
              <Input
                id="city"
                value={values.city}
                onChange={set("city")}
                autoComplete="address-level2"
              />
            </Field>
            <Field id="state" label={isNigeria ? "State" : "State / region"}>
              <Input
                id="state"
                value={values.state}
                onChange={set("state")}
                autoComplete="address-level1"
              />
            </Field>
          </div>

          <div className="flex justify-end border-t pt-5">
            <Button type="submit" size="lg" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Lock />}
              {pending ? "Checking address…" : "Check address"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
