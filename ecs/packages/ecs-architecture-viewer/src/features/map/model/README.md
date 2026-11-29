# model

What the map shows of a document, headless: `focus`, the folder shown alone, which `focusFolder` sets; `expanded`, the
features whose sub-features show, which `toggleFeature` sets; `closedLayers`, the layers whose folders fold at once,
which `toggleLayer` sets; `toggledFolds`, the folds opened or folded against their default, which `toggleFold` sets;
and `showView`, setting all four by ids. `shownPlaces`, where each node shows, is kept by `placeNodes`, in `mapModel`,
from `isFeature` and `expandableOf`; `folds`, how each fold shows, by `foldFolders`: a fold opens only with something
shown inside. Also the document's `layersOf`, the focused folder's `subtreeOf` and what its links reach `outsideOf` it,
and how a module lays its data out, `columnsOf`, left to right as data flows, with each system under what it computes,
`systemColumn`.
