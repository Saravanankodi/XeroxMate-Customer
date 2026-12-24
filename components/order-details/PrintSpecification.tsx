import type { PrintSpecification as PrintSpecificationType } from "@/types/order-details";

type SpecRow = { label: string; value: string; hint?: string };

interface Props {
  specification: PrintSpecificationType;
}

export default function PrintSpecification({ specification }: Props) {
  const specs: SpecRow[] = [
    { label: "Paper", value: specification.paper },
    { label: "Print type", value: specification.printType },
    { label: "Sides", value: specification.sides },
    { label: "Orientation", value: specification.orientation },
    { label: "Copies", value: String(specification.copies) },
    { label: "Pages", value: specification.pages },
    { label: "Page layout", value: specification.pageLayout },
    { label: "Binding", value: specification.binding },
    { label: "Extras", value: specification.extras },
    { label: "Delivery option", value: specification.deliveryOption },
  ];

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E7F4] bg-white shadow-[0px_1px_2px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] px-4 py-2.5">
        <span className="text-xs font-bold uppercase tracking-wide text-[#00236F]">
          Print Specification
        </span>

        <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F3FF] px-2.5 py-1 text-xs font-medium text-[#444651]">
          <span className="text-[#005AB6]">●</span>
          Verified Settings
        </span>
      </div>

      <div className="divide-y divide-[#DAE2FD] bg-[#F2F3FF]">
        {specs.map((spec) => {
          const pageMatch =
            spec.label === "Pages" ? spec.value.match(/^(.*?)(\(.*\))$/) : null;
          const primaryValue = pageMatch ? pageMatch[1].trim() : spec.value;
          const secondaryValue = pageMatch ? pageMatch[2] : null;

          return (
            <div
              key={spec.label}
              className="flex items-center justify-between gap-4 px-4 py-[10px]"
            >
              <span className="text-sm font-medium leading-5 text-[#444651]">
                {spec.label}
              </span>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="text-xs font-bold leading-4 text-[#131B2E]">
                  {primaryValue}
                </span>

                {secondaryValue ? (
                  <span className="text-xs font-normal leading-5 text-[#757682]">
                    {secondaryValue}
                  </span>
                ) : null}

                {spec.hint ? (
                  <span className="rounded bg-[#E0E3FF] px-2 py-0.5 text-xs font-semibold leading-5 text-[#00236F]">
                    {spec.hint}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
