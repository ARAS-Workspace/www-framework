import React from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import { routes } from '@routes';
import { rooted } from './root';

// The browser's router, in a module of its own: creating it reads the address
// bar, so whatever needs only the route table does not have to load it.
//
// The router is told that the document is adopted as it was rendered
// (hydrationData). Without it the router scrolls the first page it draws: to
// the top, though the visitor may have scrolled the rendered document while
// the app was loading, or to a place kept for another document.
const router = createBrowserRouter(rooted(routes), { hydrationData: {} });

const AppRouter: React.FC = () => <RouterProvider router={router} />;

export default AppRouter;
