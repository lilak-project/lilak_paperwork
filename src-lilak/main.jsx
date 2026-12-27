import './strings.js'
import { createRoot } from 'react-dom/client'
import { RackService } from 'racklist'
import 'racklist/rack.css'
import './reports.css'
import def from './def.jsx'
import { AllFiles, RecFiles } from './files.jsx'
import { tr } from 'lilak-ui/i18n.jsx'

// The whole service is its declaration (def.jsx); the document is made by the backend.
createRoot(document.getElementById('root')).render(<RackService def={def}
  slots={{ tabs: [{ id: 'files', label: tr('rp_files'), render: (api) => <AllFiles api={api} /> }],
    editors: { files: (tab, api) => <RecFiles key={tab.who} tab={tab} api={api} /> } }} />)
