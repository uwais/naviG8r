// The way into My loads from Home and from the top of Book a trip (owner, Nov 2026). Each screen shows it only to a
// shipper who may post loads (load.create).
import "package:flutter/material.dart";
import "package:go_router/go_router.dart";

import "../ui/tokens.dart";

class MyLoadsRow extends StatelessWidget {
  const MyLoadsRow({super.key});

  @override
  Widget build(BuildContext context) => Material(
        color: NvColors.card,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(NvRadius.card),
            side: const BorderSide(color: NvColors.line)),
        child: MergeSemantics(
          child: Semantics(
            button: true,
            child: InkWell(
              onTap: () => context.go("/customer/loads"),
              highlightColor: NvColors.sunken,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: NvSpace.targetMin),
                child: const Padding(
                  padding: EdgeInsets.all(NvSpace.s4),
                  child: Row(children: [
                    ExcludeSemantics(
                        child: Icon(Icons.inventory_2_outlined,
                            color: NvColors.slate)),
                    SizedBox(width: NvSpace.s3),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text("My loads", style: NvText.bodyStrong),
                          Text("Loads you posted for carriers",
                              style: NvText.caption),
                        ],
                      ),
                    ),
                    ExcludeSemantics(
                        child:
                            Icon(Icons.chevron_right, color: NvColors.slate)),
                  ]),
                ),
              ),
            ),
          ),
        ),
      );
}
